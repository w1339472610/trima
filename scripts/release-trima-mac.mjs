#!/usr/bin/env node
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

const DEFAULT_REPO = "w1339472610/trima";
const scriptDir = NodePath.dirname(NodeURL.fileURLToPath(import.meta.url));
const repoRoot = NodePath.resolve(scriptDir, "..");

function printHelp() {
  console.log(`Usage: node scripts/release-trima-mac.mjs [options]

Build a macOS Trima package with GitHub auto-update feed baked in, build the
Linux x64 headless CLI runtime archive + SHA256SUMS (via Docker/OrbStack), and
publish all release assets to GitHub Releases.

Options:
  --repo <owner/repo>     GitHub releases repository (default: $T3CODE_DESKTOP_UPDATE_REPOSITORY or ${DEFAULT_REPO})
  --version <x.y.z>       App version to build/publish (default: apps/desktop/package.json version)
  --arch <arm64|x64>      Target macOS architecture (default: host arch)
  --output-dir <dir>      Output directory for built macOS artifacts (default: release/trima-mac-<version>-<arch>)
  --linux-output-dir <dir> Output directory for Linux CLI artifacts (default: release/trima-linux-<version>-x64)
  --skip-linux-cli        Skip building and uploading the Linux x64 CLI archive + SHA256SUMS
  --notes <text>          Release notes text
  --notes-file <path>     Path to a markdown file for release notes
  --signed                Pass --signed to build-desktop-artifact.ts
  --skip-build            Skip building and only publish existing artifacts from --output-dir
  --build-only            Build artifacts and print upload instructions without publishing
  --draft                 Create GitHub release as draft
  --prerelease            Mark GitHub release as prerelease
  -h, --help              Show this help message
`);
}

function parseArgs(argv) {
  const opts = {
    repo: process.env.T3CODE_DESKTOP_UPDATE_REPOSITORY?.trim() || DEFAULT_REPO,
    version: undefined,
    // oxlint-disable-next-line t3code/no-global-process-runtime -- Standalone Node CLI script has no Effect runtime.
    arch: NodeOS.arch() === "x64" ? "x64" : "arm64",
    outputDir: undefined,
    linuxOutputDir: undefined,
    withLinuxCli: true,
    notes: undefined,
    notesFile: undefined,
    signed: false,
    skipBuild: false,
    buildOnly: false,
    draft: false,
    prerelease: undefined,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      printHelp();
      process.exit(0);
    } else if (arg === "--repo") {
      opts.repo = argv[++i];
    } else if (arg === "--version") {
      opts.version = argv[++i];
    } else if (arg === "--arch") {
      opts.arch = argv[++i];
    } else if (arg === "--output-dir") {
      opts.outputDir = argv[++i];
    } else if (arg === "--linux-output-dir") {
      opts.linuxOutputDir = argv[++i];
    } else if (arg === "--skip-linux-cli" || arg === "--no-linux-cli") {
      opts.withLinuxCli = false;
    } else if (arg === "--notes") {
      opts.notes = argv[++i];
    } else if (arg === "--notes-file") {
      opts.notesFile = argv[++i];
    } else if (arg === "--signed") {
      opts.signed = true;
    } else if (arg === "--skip-build") {
      opts.skipBuild = true;
    } else if (arg === "--build-only") {
      opts.buildOnly = true;
    } else if (arg === "--draft") {
      opts.draft = true;
    } else if (arg === "--prerelease") {
      opts.prerelease = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!opts.repo || !/^[^/]+\/[^/]+$/.test(opts.repo)) {
    throw new Error(`Invalid --repo "${opts.repo}". Expected "owner/repo".`);
  }
  if (opts.arch !== "arm64" && opts.arch !== "x64") {
    throw new Error(`Unsupported --arch "${opts.arch}". Expected "arm64" or "x64".`);
  }

  const desktopPkg = JSON.parse(
    NodeFS.readFileSync(NodePath.join(repoRoot, "apps/desktop/package.json"), "utf8"),
  );
  opts.version = (opts.version || desktopPkg.version || "").trim();
  if (!opts.version) {
    throw new Error("Could not determine version from --version or apps/desktop/package.json.");
  }

  if (opts.prerelease === undefined) {
    opts.prerelease = /-nightly\.|-beta\.|-alpha\.|-rc\./i.test(opts.version);
  }

  opts.outputDir = NodePath.resolve(
    repoRoot,
    opts.outputDir || NodePath.join("release", `trima-mac-${opts.version}-${opts.arch}`),
  );
  opts.linuxOutputDir = NodePath.resolve(
    repoRoot,
    opts.linuxOutputDir || NodePath.join("release", `trima-linux-${opts.version}-x64`),
  );

  return opts;
}

function collectReleaseAssets(outputDir) {
  if (!NodeFS.existsSync(outputDir)) {
    throw new Error(`Output directory does not exist: ${outputDir}`);
  }
  const entries = NodeFS.readdirSync(outputDir, { withFileTypes: true });
  const assetFiles = entries
    .filter(
      (entry) =>
        entry.isFile() &&
        (/^(?:latest|beta|nightly)-mac(?:-[^.]+)?\.yml$/.test(entry.name) ||
          /\.(?:zip|dmg)(?:\.blockmap)?$/.test(entry.name)),
    )
    .map((entry) => NodePath.join(outputDir, entry.name))
    .sort();

  const hasZip = assetFiles.some((file) => file.endsWith(".zip"));
  const hasManifest = assetFiles.some((file) =>
    /-mac(?:-[^.]+)?\.yml$/.test(NodePath.basename(file)),
  );
  if (!hasZip || !hasManifest) {
    throw new Error(
      `Release output in ${outputDir} is missing required macOS auto-update assets (need .zip and latest/beta/nightly-mac.yml). Found: ${assetFiles.map((f) => NodePath.basename(f)).join(", ") || "(none)"}`,
    );
  }
  return assetFiles;
}

function collectLinuxCliAssets(linuxOutputDir, version) {
  const archivePath = NodePath.join(linuxOutputDir, `t3-${version}-linux-x64.tar.gz`);
  const checksumsPath = NodePath.join(linuxOutputDir, "SHA256SUMS");
  if (!NodeFS.existsSync(archivePath) || !NodeFS.existsSync(checksumsPath)) {
    throw new Error(
      `Linux CLI release output in ${linuxOutputDir} is missing required assets (need t3-${version}-linux-x64.tar.gz and SHA256SUMS). Pass --skip-linux-cli to publish macOS only.`,
    );
  }
  return [archivePath, checksumsPath];
}

function contentTypeForAsset(fileName) {
  if (fileName.endsWith(".yml") || fileName.endsWith(".yaml")) return "text/yaml; charset=utf-8";
  if (fileName.endsWith(".zip")) return "application/zip";
  if (fileName.endsWith(".dmg")) return "application/x-apple-diskimage";
  if (fileName.endsWith(".tar.gz")) return "application/gzip";
  if (fileName === "SHA256SUMS") return "text/plain; charset=utf-8";
  return "application/octet-stream";
}

async function publishWithGitHubApi({
  repo,
  tag,
  version,
  targetCommit,
  notes,
  draft,
  prerelease,
  assets,
  token,
}) {
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
  };

  let release;
  const existingRes = await fetch(
    `https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`,
    {
      headers,
    },
  );
  if (existingRes.status === 200) {
    release = await existingRes.json();
    console.log(`Found existing GitHub release ${tag}: ${release.html_url}`);
  } else if (existingRes.status === 404) {
    const createRes = await fetch(`https://api.github.com/repos/${repo}/releases`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        tag_name: tag,
        target_commitish: targetCommit,
        name: `Trima ${version}`,
        body: notes || `Trima ${version}`,
        draft,
        prerelease,
      }),
    });
    if (!createRes.ok) {
      throw new Error(
        `Failed to create GitHub release (${createRes.status}): ${await createRes.text()}`,
      );
    }
    release = await createRes.json();
    console.log(`Created GitHub release ${tag}: ${release.html_url}`);
  } else {
    throw new Error(
      `Failed to query GitHub release (${existingRes.status}): ${await existingRes.text()}`,
    );
  }

  const uploadUrlBase = String(release.upload_url).replace(/\{[^}]+\}$/, "");
  const existingAssets = Array.isArray(release.assets) ? release.assets : [];

  for (const filePath of assets) {
    const fileName = NodePath.basename(filePath);
    const prev = existingAssets.find((asset) => asset.name === fileName);
    if (prev) {
      const delRes = await fetch(
        `https://api.github.com/repos/${repo}/releases/assets/${prev.id}`,
        {
          method: "DELETE",
          headers,
        },
      );
      if (!delRes.ok) {
        throw new Error(
          `Failed to replace existing asset ${fileName} (${delRes.status}): ${await delRes.text()}`,
        );
      }
    }

    const body = NodeFS.readFileSync(filePath);
    console.log(`Uploading ${fileName} (${(body.length / (1024 * 1024)).toFixed(1)} MB)...`);
    const uploadRes = await fetch(`${uploadUrlBase}?name=${encodeURIComponent(fileName)}`, {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": contentTypeForAsset(fileName),
        "Content-Length": String(body.length),
      },
      body,
    });
    if (!uploadRes.ok) {
      throw new Error(
        `Failed to upload ${fileName} (${uploadRes.status}): ${await uploadRes.text()}`,
      );
    }
  }

  console.log(`\nPublished Trima ${version} to ${release.html_url}`);
}

function resolveGhBinary() {
  for (const candidate of ["gh", "/opt/homebrew/bin/gh", "/usr/local/bin/gh"]) {
    if (NodeChildProcess.spawnSync(candidate, ["--version"], { stdio: "ignore" }).status === 0) {
      return candidate;
    }
  }
  return null;
}

function publishWithGhCli({
  ghBin,
  repo,
  tag,
  version,
  targetCommit,
  notes,
  draft,
  prerelease,
  assets,
}) {
  const view = NodeChildProcess.spawnSync(ghBin, ["release", "view", tag, "--repo", repo], {
    stdio: "ignore",
  });
  if (view.status === 0) {
    const upload = NodeChildProcess.spawnSync(
      ghBin,
      ["release", "upload", tag, "--repo", repo, "--clobber", ...assets],
      { stdio: "inherit" },
    );
    if (upload.status !== 0) {
      throw new Error(`gh release upload failed with exit code ${upload.status}`);
    }
    return;
  }

  const args = [
    "release",
    "create",
    tag,
    "--target",
    targetCommit,
    "--repo",
    repo,
    "--title",
    `Trima ${version}`,
    "--notes",
    notes || `Trima ${version}`,
    ...(draft ? ["--draft"] : []),
    ...(prerelease ? ["--prerelease"] : []),
    ...assets,
  ];
  const create = NodeChildProcess.spawnSync(ghBin, args, { stdio: "inherit" });
  if (create.status !== 0) {
    throw new Error(`gh release create failed with exit code ${create.status}`);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const tag = `v${opts.version}`;
  const notes = opts.notesFile
    ? NodeFS.readFileSync(NodePath.resolve(opts.notesFile), "utf8")
    : opts.notes;

  if (!opts.skipBuild) {
    NodeFS.mkdirSync(opts.outputDir, { recursive: true });
    console.log(
      `Building Trima ${opts.version} (mac/${opts.arch}) with update repo ${opts.repo}...`,
    );
    const buildArgs = [
      "scripts/build-desktop-artifact.ts",
      "--platform",
      "mac",
      "--target",
      "dmg",
      "--arch",
      opts.arch,
      "--build-version",
      opts.version,
      "--output-dir",
      opts.outputDir,
      ...(opts.signed ? ["--signed"] : []),
    ];
    const repoBinDir = NodePath.join(repoRoot, "node_modules", ".bin");
    const envPath = [repoBinDir, "/opt/homebrew/bin", process.env.PATH || ""]
      .filter(Boolean)
      .join(NodePath.delimiter);
    const build = NodeChildProcess.spawnSync(process.execPath, buildArgs, {
      cwd: repoRoot,
      stdio: "inherit",
      env: {
        ...process.env,
        PATH: envPath,
        T3CODE_DESKTOP_UPDATE_REPOSITORY: opts.repo,
      },
    });
    if (build.status !== 0) {
      process.exit(build.status ?? 1);
    }

    if (opts.withLinuxCli) {
      console.log(`\nBuilding Trima ${opts.version} Linux x64 CLI runtime archive + SHA256SUMS...`);
      const linuxBuild = NodeChildProcess.spawnSync(
        process.execPath,
        [
          "scripts/build-trima-linux-cli.mjs",
          "--version",
          opts.version,
          "--arch",
          "x64",
          "--output-dir",
          opts.linuxOutputDir,
        ],
        {
          cwd: repoRoot,
          stdio: "inherit",
        },
      );
      if (linuxBuild.status !== 0) {
        process.exit(linuxBuild.status ?? 1);
      }
    }
  }

  const assets = [
    ...collectReleaseAssets(opts.outputDir),
    ...(opts.withLinuxCli ? collectLinuxCliAssets(opts.linuxOutputDir, opts.version) : []),
  ];
  const headCommit = NodeChildProcess.spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: repoRoot,
    encoding: "utf8",
  }).stdout.trim();
  console.log("\nReady release assets:");
  for (const file of assets) {
    const sizeMb = (NodeFS.statSync(file).size / (1024 * 1024)).toFixed(1);
    console.log(`  - ${file} (${sizeMb} MB)`);
  }

  if (opts.buildOnly) {
    console.log(
      `\nBuild-only mode complete. Upload the files above to:\n  https://github.com/${opts.repo}/releases/new?tag=${encodeURIComponent(tag)}`,
    );
    return;
  }

  const token = process.env.GITHUB_TOKEN?.trim() || process.env.GH_TOKEN?.trim();
  if (token) {
    await publishWithGitHubApi({
      repo: opts.repo,
      tag,
      version: opts.version,
      targetCommit: headCommit,
      notes,
      draft: opts.draft,
      prerelease: opts.prerelease,
      assets,
      token,
    });
    return;
  }

  const ghBin = resolveGhBinary();
  if (ghBin) {
    publishWithGhCli({
      ghBin,
      repo: opts.repo,
      tag,
      version: opts.version,
      targetCommit: headCommit,
      notes,
      draft: opts.draft,
      prerelease: opts.prerelease,
      assets,
    });
    return;
  }

  console.log(
    `\nNo GITHUB_TOKEN / GH_TOKEN or gh CLI found; skipping automatic upload.\n` +
      `To publish automatically, re-run with:\n` +
      `  GITHUB_TOKEN=<your_token> node scripts/release-trima-mac.mjs --repo ${opts.repo} --version ${opts.version} --arch ${opts.arch} --output-dir "${opts.outputDir}" --skip-build\n` +
      `Or upload the files above manually at:\n` +
      `  https://github.com/${opts.repo}/releases/new?tag=${encodeURIComponent(tag)}`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
