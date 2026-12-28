# Agent Island

*[Tiếng Việt](README.md) · English*

A small "Dynamic Island" at the top centre of your Windows screen. It shows what your **Claude Code** agents (CLI, VS Code extension, Claude app) and **Codex** are doing: how many agents, which project, running, waiting for you to approve, done, or unusually quiet. You approve permission requests right on the island. It also has an assistant chat (through the Claude CLI or Codex CLI) and utilities: calendar, quick controls, notifications, synced lyrics, voice, notes, timers, a file shelf and a launcher.

| Collapsed: a status pill | Expanded: agent list and dock | Permission request on the island |
|---|---|---|
| ![The pill: one agent running, one done, one inbox item](docs/visual-baseline/en/pill-busy@1x.png) | ![Expanded island: two agents and the dock tabs](docs/visual-baseline/en/expanded-home@1x.png) | ![A request to run npm test with four buttons](docs/visual-baseline/en/notice-perm@1x.png) |

*These are the reference images of the visual-regression suite, built from sample data, not anyone's real session.*

- **It never gets in the agents' way:** if Agent Island is closed, Claude and Codex keep working normally. The hook always exits 0, prints nothing, and writes to a spool file while the app is off.
- **Independent modules:** every feature has its own switch in Settings › Features. A module that fails turns itself off and shows ⚠ while the others keep running. The newer modules (Calendar, Controls, Peeks, Notifications, Lyrics, Updates, Codex) are **off by default**.
- **Private:** no telemetry; your data stays on your PC ([summary below](#privacy-in-one-minute)).

> The in-depth guides (user guide, feature status, development) are written in Vietnamese: [`docs/user-guide.md`](docs/user-guide.md), [`docs/features.md`](docs/features.md), [`docs/development.md`](docs/development.md). The troubleshooting guide and this README are available in English.

## Requirements

- Windows 10/11 (verified on Windows 11). There is code for macOS but it is **not verified** and there is no `.dmg`.
- Claude Code and/or Codex CLI if you want to monitor them or use them as the assistant (tried with Claude Code 2.1.347–2.1.348 and Codex CLI 0.166.0).
- Agent hooks are Node.js scripts (**Node.js** 22 or newer is what is tested). Claude Code and Codex on Windows **do not need Node.js**: without it the app installs a hook that runs with the built-in Windows PowerShell 5.1 (slower: PowerShell takes about a second to start for each hook). Gemini, Cursor, Copilot and remote hooks (WSL/SSH/container) still need Node.js.

## Install

> **Status:** no release has been published on the Releases page yet. When one is, you will find `Agent-Island-Setup-X.Y.Z.exe` there. Until then you can run from source: see [`docs/development.md`](docs/development.md).

1. Download `Agent-Island-Setup-X.Y.Z.exe` from this repository's [GitHub Releases](https://github.com/nguyenngoctuyen11032003/agent-island/releases) (only from there).
2. Compare its SHA-256 with the line at the bottom of the release notes: run `Get-FileHash .\Agent-Island-Setup-X.Y.Z.exe -Algorithm SHA256` in PowerShell; the result must match character for character. Full instructions (in Vietnamese): [`docs/releases/PROCESS.md`](docs/releases/PROCESS.md#kiểm-tra-bản-tải-về-dành-cho-người-dùng-cuối).
3. Run the installer. It installs per user (no administrator rights needed) and lets you choose the folder.
4. The build is **not code-signed yet**, so Windows SmartScreen may show "Windows protected your PC": after checking the SHA-256, choose **More info** › **Run anyway**. Signing policy for when a certificate exists: [`CODE_SIGNING_POLICY.md`](CODE_SIGNING_POLICY.md).
5. Start Agent Island (tray icon; the island appears at the top centre of the screen). The first run shows a 5-step welcome guide.

### Connect Claude Code and Codex

1. Open **Settings › Assistant & agents**, pick **Claude Code** or **Codex** and press **Install**. This adds Agent Island's hook to the agent's configuration, with a backup, without overwriting your own hooks.
2. Restart Claude sessions that are already open so they pick up the hook. For Codex, open Codex, type `/hooks` and trust the Agent Island hooks (once).
3. To approve permission requests on the island, turn on "Allow / Deny right on the island" in **Settings › Assistant & agents** (off by default; when off, the question is still asked in the terminal).

Details and command-line install: [`docs/user-guide.md`](docs/user-guide.md#kết-nối-agent) (Vietnamese).

## Update

Update checks **only run when you turn on** the Updates module (off by default) or press "Check now" in **Settings › About › Updates**. Downloading and installing only happen when you press the button; before the installer runs, the app verifies the file's SHA-256 (and the Ed25519 signature when the release carries a public key). This path has not yet been tried across two real releases. You can also download a newer installer from the Releases page and run it over the old one.

## Uninstall

1. Open **Windows Settings › Apps**, find **Agent Island** and choose Uninstall.
2. The uninstaller asks two questions, both defaulting to **No**:
   - remove Agent Island's hooks from Claude Code (`~/.claude/settings.json`) and Codex (`~/.codex/hooks.json`) — only Agent Island's own entries, with a backup;
   - delete Agent Island's data (`~/.agent-island`: settings, history, logs).
3. Answer **Yes** to both for a clean removal. If you answered No you can still clean up by hand: remove the hooks in Settings › Assistant & agents, then delete the `~/.agent-island` folder.

## Quick use

- **Collapsed:** a pill with coloured dots and the number of agents per state. When an agent is **waiting for you** or **done**, the island pops up by itself.
- **Expanded:** hover over the island (or click, depending on your setting) to see the list; click a row for that session's timeline. **Esc** collapses the island; **right-click** opens a quick menu.
- **Default shortcuts:** Ctrl+Alt+K expand/collapse · Ctrl+Alt+G open the assistant · Ctrl+Alt+W push to talk · Ctrl+Alt+Space quick search. Change them in **Settings › Shortcuts**.
- **Find any setting:** the search box at the top of the Settings window (accent-insensitive for Vietnamese).

## FAQ

**The island does not show, or sees no session?** Open **Settings › About › Advanced › Troubleshooting** and press **Check everything**: the app probes your PC for real and tells you what it found and how to fix it (notifications not showing, hooks not working, island on the wrong screen, shortcut conflicts, a game or full-screen app blocking the island). Same content in [`docs/troubleshooting.en.md`](docs/troubleshooting.en.md).

![The Troubleshooting page](docs/img/troubleshooting-en.png)

**Does closing Agent Island affect Claude/Codex?** No. The hook always exits 0 and prints nothing; while the app is off, events go to `~/.agent-island/spool.ndjson` and are read back the next time it starts.

**Permission approval on the island shows nothing?** You need the hook installed with permissions (the Install button in Settings › Assistant & agents) **and** "Allow / Deny right on the island" turned on. The island only receives a request when Claude really asks: in auto/bypass permission mode, with `claude -p`, or when Claude allows an action by itself there is nothing to approve.

**SmartScreen warns during install?** The current build is not code-signed. The warning does not mean the file is infected; compare the SHA-256, then choose "More info › Run anyway" (see [Install](#install)).

**How much does it cost in resources?** Measured on the main build (see [`docs/features.md`](docs/features.md#hạn-chế-đã-biết), Vietnamese): about 304 MB private memory with default settings, 432–535 MB with every module on; CPU with one running agent is about 3–4% of one core. Turn off modules you do not use to reduce it.

**Does it work on macOS?** There is code, but it is not verified and there is no `.dmg`.

**Which features have been tried for real?** [`docs/features.md`](docs/features.md) uses ✅ only for things run on a real Windows 11 machine, and ⚠️ with a reason for everything else.

## Privacy in one minute

- **No telemetry.** The internal server only listens on `127.0.0.1`, requires a token and rejects requests that carry an `Origin`.
- Secrets (`sk-…` keys, `Bearer`, `KEY=`, passwords…) are masked before being shown, stored or logged. Prompts and commands are stored up to 80 characters, and storage can be turned off.
- The app **only goes online when you turn on or press something specific**: asking the assistant (through your own signed-in CLI), a calendar iCal link you paste, lyrics (when you consent), update checks, the first-time voice model download. Speech is recognised **on your PC**.
- All data lives in `~/.agent-island/`. Full table of every connection: [`docs/user-guide.md`](docs/user-guide.md#riêng-tư-và-kết-nối-mạng) (Vietnamese); bilingual policy: [`docs/privacy.md`](docs/privacy.md).

## Security

- Report vulnerabilities **privately** as described in [`SECURITY.md`](SECURITY.md) (do not open a public issue).
- Phone pairing threat model: [`docs/pairing-threat-model.md`](docs/pairing-threat-model.md).
- Releases ship with SHA-256 (`SHA256SUMS`) and a CycloneDX SBOM; how to check SHA-256, the Ed25519 signature and deal with SmartScreen: [`docs/releases/PROCESS.md`](docs/releases/PROCESS.md#kiểm-tra-bản-tải-về-dành-cho-người-dùng-cuối).
- The installer is currently **not code-signed** (Authenticode). The packaged app enables Electron Fuses (`ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS`, `--inspect` off; code only loads from `app.asar`).

## Documents

| Document | Contents |
|---|---|
| [`docs/troubleshooting.en.md`](docs/troubleshooting.en.md) | Troubleshooting (same content as the in-app page) |
| [`docs/user-guide.md`](docs/user-guide.md) | Full user guide (Vietnamese) |
| [`docs/features.md`](docs/features.md) | Feature table and verification status, comparison with Quiera Island, limits (Vietnamese) |
| [`docs/privacy.md`](docs/privacy.md) | Privacy policy (vi/en) |
| [`CHANGELOG.md`](CHANGELOG.md) | Change history (Vietnamese) |
| [`docs/development.md`](docs/development.md) | Run from source, short architecture, releasing (Vietnamese) |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Contributing, rules, testing (Vietnamese) |

## License

**GPL-3.0-or-later** (see `LICENSE`, `THIRD_PARTY_NOTICES.md`). The look and ideas draw on [Quiera Island](https://github.com/quierapro/quiera-island) (GPL-3.0), rewritten in TypeScript without copying code.
