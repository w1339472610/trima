#!/usr/bin/env node
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

const scriptDir = NodePath.dirname(NodeURL.fileURLToPath(import.meta.url));
const repoRoot = NodePath.resolve(scriptDir, "..");
const defaultDockerfile = NodePath.join(scriptDir, "docker", "Dockerfile.linux-build");
const DEFAULT_IMAGE = "trima-linux-builder:x64";

function printHelp() {
  console.log(`Usage: node scripts/build-trima-linux-cli.mjs [options]

Build the Linux x64 headless CLI runtime archive (t3-<version>-linux-x64.tar.gz)
and SHA256SUMS inside a Docker/OrbStack container without modifying host node_modules.

Options:
  --version <x.y.z>     Version to build (default: apps/desktop/package.json version)
  --arch <x64>          Target Linux architecture (currently supports x64)
  --ref <git-ref>       Git ref to export into the container (default: HEAD)
  --output-dir <dir>    Output directory (default: release/trima-linux-<version>-<arch>)
  --image <name>        Docker builder image name (default: ${DEFAULT_IMAGE})
  -h, --help            Show this help message
`);
}

function parseArgs(argv) {
  const opts = {
    version: undefined,
    arch: "x64",
    ref: "HEAD",
    outputDir: undefined,
    image: DEFAULT_IMAGE,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      printHelp();
      process.exit(0);
    } else if (arg === "--version") {
      opts.version = argv[++i];
    } else if (arg === "--arch") {
      opts.arch = argv[++i];
    } else if (arg === "--ref") {
      opts.ref = argv[++i];
    } else if (arg === "--output-dir") {
      opts.outputDir = argv[++i];
    } else if (arg === "--image") {
      opts.image = argv[++i];
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (opts.arch !== "x64") {
    throw new Error(`Unsupported --arch "${opts.arch}". Currently only "x64" is supported.`);
  }

  const desktopPkg = JSON.parse(
    NodeFS.readFileSync(NodePath.join(repoRoot, "apps/desktop/package.json"), "utf8"),
  );
  opts.version = (opts.version || desktopPkg.version || "").trim();
  if (!opts.version) {
    throw new Error("Could not determine version from --version or apps/desktop/package.json.");
  }

  opts.outputDir = NodePath.resolve(
    repoRoot,
    opts.outputDir || NodePath.join("release", `trima-linux-${opts.version}-${opts.arch}`),
  );

  return opts;
}

export function resolveDockerBinary() {
  const candidates = [
    "docker",
    NodePath.join(NodeOS.homedir(), ".orbstack/bin/docker"),
    "/usr/local/bin/docker",
    "/opt/homebrew/bin/docker",
  ];
  for (const candidate of candidates) {
    if (NodeChildProcess.spawnSync(candidate, ["--version"], { stdio: "ignore" }).status === 0) {
      return candidate;
    }
  }
  return null;
}

function runOrThrow(cmd, args, options = {}) {
  const result = NodeChildProcess.spawnSync(cmd, args, {
    stdio: "inherit",
    ...options,
  });
  if (result.status !== 0) {
    throw new Error(`Command failed (${result.status}): ${cmd} ${args.join(" ")}`);
  }
}

function ensureBuilderImage(dockerBin, image) {
  const inspect = NodeChildProcess.spawnSync(dockerBin, ["image", "inspect", image], {
    stdio: "ignore",
  });
  if (inspect.status === 0) {
    return;
  }
  console.log(`Builder image ${image} not found locally; building from ${defaultDockerfile}...`);
  runOrThrow(dockerBin, [
    "build",
    "--platform=linux/amd64",
    "-t",
    image,
    "-f",
    defaultDockerfile,
    NodePath.dirname(defaultDockerfile),
  ]);
}

function computeSha256(filePath) {
  const hash = NodeCrypto.createHash("sha256");
  hash.update(NodeFS.readFileSync(filePath));
  return hash.digest("hex");
}

function streamGitArchiveIntoContainer(dockerBin, ref, containerName) {
  const git = NodeChildProcess.spawn("git", ["-C", repoRoot, "archive", "--format=tar", ref], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  const dockerCp = NodeChildProcess.spawn(dockerBin, ["cp", "-", `${containerName}:/build`], {
    stdio: ["pipe", "inherit", "inherit"],
  });

  git.stdout.pipe(dockerCp.stdin);

  return new Promise((resolve, reject) => {
    let gitCode = null;
    let cpCode = null;
    const maybeDone = () => {
      if (gitCode === null || cpCode === null) return;
      if (gitCode !== 0) {
        reject(new Error(`git archive exited with code ${gitCode}`));
      } else if (cpCode !== 0) {
        reject(new Error(`docker cp exited with code ${cpCode}`));
      } else {
        resolve();
      }
    };
    git.on("error", reject);
    dockerCp.on("error", reject);
    git.on("close", (code) => {
      gitCode = code ?? 1;
      maybeDone();
    });
    dockerCp.on("close", (code) => {
      cpCode = code ?? 1;
      maybeDone();
    });
  });
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const dockerBin = resolveDockerBinary();
  if (!dockerBin) {
    throw new Error(
      "Docker / OrbStack CLI not found. Install OrbStack (or Docker) and make sure it is running, or pass --skip-linux-cli to release-trima-mac.mjs.",
    );
  }

  ensureBuilderImage(dockerBin, opts.image);

  const archiveName = `t3-${opts.version}-linux-${opts.arch}.tar.gz`;
  const containerName = `trima-cli-build-${opts.version.replace(/[^a-zA-Z0-9._-]/g, "-")}`;
  NodeFS.mkdirSync(opts.outputDir, { recursive: true });

  NodeChildProcess.spawnSync(dockerBin, ["rm", "-f", containerName], { stdio: "ignore" });

  const buildScript = [
    "mkdir -p /out /tmp/cli-rm/linux-x64",
    'echo "=== [1/6] Ensure patchelf ==="',
    "command -v patchelf >/dev/null 2>&1 || (apt-get update && apt-get install -y --no-install-recommends patchelf && rm -rf /var/lib/apt/lists/*)",
    'echo "=== [2/6] pnpm install & align package versions ==="',
    "pnpm install --no-frozen-lockfile --filter=t3... --filter=@t3tools/scripts...",
    `node scripts/update-release-package-versions.ts ${JSON.stringify(opts.version)}`,
    'echo "=== [3/6] Build server & web client ==="',
    "vp run --filter t3 build",
    "node scripts/apply-web-brand-assets.ts production apps/server/dist/client",
    'echo "=== [4/6] Build resource monitor ==="',
    "cargo build --locked --release --manifest-path native/resource-monitor/Cargo.toml --target x86_64-unknown-linux-gnu",
    "cp native/resource-monitor/target/x86_64-unknown-linux-gnu/release/t3-resource-monitor /tmp/cli-rm/linux-x64/t3-resource-monitor",
    "rm -rf native/resource-monitor/target",
    'echo "=== [5/6] Build CLI single executable ==="',
    "node apps/server/scripts/cli.ts build-exe",
    `echo "=== [6/6] Package ${archiveName} ==="`,
    `node scripts/build-cli-archive.ts --platform linux --arch ${opts.arch} --version ${JSON.stringify(opts.version)} --resource-monitor-dir /tmp/cli-rm --output-dir /out`,
    "ls -lh /out",
  ].join("\n");

  try {
    console.log(
      `Creating container ${containerName} to build ${archiveName} from ref ${opts.ref}...`,
    );
    runOrThrow(dockerBin, [
      "create",
      "--name",
      containerName,
      "--platform=linux/amd64",
      "-e",
      "CI=true",
      "-e",
      "PATH=/build/node_modules/.bin:/usr/local/cargo/bin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
      opts.image,
      "bash",
      "-euo",
      "pipefail",
      "-c",
      buildScript,
    ]);

    console.log(`Streaming git archive (${opts.ref}) into ${containerName}:/build...`);
    await streamGitArchiveIntoContainer(dockerBin, opts.ref, containerName);

    console.log(`Starting ${containerName}...`);
    runOrThrow(dockerBin, ["start", "-a", containerName]);

    const archiveDest = NodePath.join(opts.outputDir, archiveName);
    runOrThrow(dockerBin, ["cp", `${containerName}:/out/${archiveName}`, archiveDest]);

    const sha256 = computeSha256(archiveDest);
    const checksumsPath = NodePath.join(opts.outputDir, "SHA256SUMS");
    NodeFS.writeFileSync(checksumsPath, `${sha256}  ${archiveName}\n`, "utf8");

    const sizeMb = (NodeFS.statSync(archiveDest).size / (1024 * 1024)).toFixed(1);
    console.log(`\nBuilt Linux CLI assets in ${opts.outputDir}:`);
    console.log(`  - ${archiveName} (${sizeMb} MB, sha256: ${sha256})`);
    console.log(`  - SHA256SUMS`);
  } finally {
    NodeChildProcess.spawnSync(dockerBin, ["rm", "-f", containerName], { stdio: "ignore" });
  }
}

const isDirectRun =
  process.argv[1] !== undefined &&
  NodePath.resolve(process.argv[1]) === NodeURL.fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
