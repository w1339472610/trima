<p align="center">
  <a href="https://github.com/w1339472610/trima">
    <img src="./assets/prod/black-macos-1024.png" width="84" height="84" alt="Trima logo" />
  </a>
</p>

<h1 align="center">Trima</h1>

<p align="center">Local-first GUI &amp; multi-agent workspace for coding agents.</p>

<p align="center">
  <a href="https://github.com/w1339472610/trima/releases/latest"><strong>Download Latest Release</strong></a> ·
  <a href="https://github.com/w1339472610/trima/releases">All Releases</a> ·
  <a href="./docs/README.md">Docs</a> ·
  <a href="https://github.com/w1339472610/trima/issues">Issues</a>
</p>

Trima runs coding agents locally on your machine and unifies them into one fast desktop, web, and mobile workspace — with built-in multi-agent orchestration, Messenger spaces, Git worktrees, and automatic updates.

It works with **Claude Code**, **Codex**, **OpenCode**, **Grok Build**, **Antigravity**, **Kiro**, **Pi**, **Muse Code**, **fx**, and any [ACP](./docs/user/providers-acp.md) agent you have installed.

## Highlights

- **Bring your own subscriptions.** Trima drives the agent CLIs you are already signed in to — no token markup or lock-in.
- **Multi-agent & multi-model.** Switch models mid-thread, run parallel subagents, or collaborate across specialized assistants in Messenger spaces.
- **Built-in Git worktrees.** Isolate threads in dedicated worktrees, inspect diffs, and commit or open pull requests directly from the UI.
- **Remote ready.** Control your local Trima server over LAN, Tailscale, or tunnel from another browser or mobile device.
- **Auto-updates on macOS.** Checks [GitHub Releases](https://github.com/w1339472610/trima/releases) automatically and supports one-click in-place updates with atomic bundle swap and rollback protection.

## Download & Install

### macOS (Apple Silicon & Intel)

1. Download the latest `Trima-<version>-<arch>.dmg` from [GitHub Releases](https://github.com/w1339472610/trima/releases/latest).
2. Drag **Trima** into `/Applications` and launch it.
3. Future updates are detected automatically inside Trima — click **Restart to update** to upgrade in place.

> **First launch note (unsigned builds):** If macOS Gatekeeper blocks the first launch, right-click `Trima (Beta).app` in `/Applications` → **Open**, or run `xattr -dr com.apple.quarantine "/Applications/Trima (Beta).app"`.

### Sign in to an agent

Trima drives at least one locally installed coding agent CLI, such as:

- [Claude Code](https://claude.com/product/claude-code) (`claude auth login`)
- [Codex CLI](https://developers.openai.com/codex/cli) (`codex login`)

See [Provider setup](./docs/user/install.md#providers) for additional providers.

## Development

```bash
# Install dependencies
vp i

# Start dev server
vp run dev
```

See [Development Runbook](./docs/operations/00_development.md) and [Architecture Overview](./docs/internals/01_architecture.md) for details.

## Building & Releasing (macOS)

With `gh` authenticated (or `GITHUB_TOKEN` set), build and publish a new macOS release with auto-update metadata (`latest-mac.yml`, `.zip`, `.dmg`, `.blockmap`) to `w1339472610/trima`:

```bash
# Build & publish using the version in apps/desktop/package.json
node scripts/release-trima-mac.mjs

# Or specify version and release notes
node scripts/release-trima-mac.mjs --version 0.1.14 --notes "Release notes here"

# Build only without uploading
node scripts/release-trima-mac.mjs --build-only
```

## License & Attribution

Source code is licensed under the [MIT License](./LICENSE).

Trima is an independent project built on top of the open-source [T3 Code](https://github.com/pingdotgg/t3code) codebase and is **not** affiliated with or endorsed by T3 Tools, Inc.
