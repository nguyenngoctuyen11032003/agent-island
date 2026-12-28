# Troubleshooting

This page goes with **Settings › About › Advanced › Troubleshooting** inside the app (right below "Health & diagnostics"). Every section below has an **Run automatic check** button that really probes your PC and then tells you what the app found and how to fix it. You can read this page first, or open the page in the app and press the buttons.

Vietnamese version: [`troubleshooting.md`](troubleshooting.md).

![The Troubleshooting page after pressing "Check everything"](img/troubleshooting-en.png)

*A real screenshot from a run on a development PC. In this run three shortcuts are reported as "could not be registered" because another Agent Island instance running on the same PC was holding them; your PC will give different results.*

## The buttons in the app

- **Check everything** runs the five checks one after another. The summary line shows how many items were checked, how many problems and how many things are worth a look.
- **Run automatic check** (per item) runs just that item; afterwards the button becomes **Check again**. Each item shows when it was checked and how long it took.
- Every result has a level: **OK**, **Note**, **Look** or **Problem**, plus a **How to fix** line when you need to act.
- **Open …** buttons under a result take you to the matching Settings page of the app or of Windows. **Put the island back on the right screen** is the only button that changes something itself: it asks the island to recompute its position and then re-checks.

In the tables below, text in braces such as `{exe}` is where the app fills in the real value (app name, port, shortcut name…). The **Code** column is the internal code of each finding, handy when reporting a bug.

## Privacy of the checks

- Every check runs on your PC and **sends nothing over the network**. The port probe only connects to `127.0.0.1`.
- *Notifications do not show* sends **one** test notification to your own island (stated on the page).
- *A game or full-screen app blocks the island* looks once at which app is in front and whether it is full screen; the app name only appears in the result on screen and is **not recorded**.
- The checks **do not change settings** in the app or in Windows. The only thing the app does by itself is the **Put the island back on the right screen** button.

## 1. Notifications do not show

**Symptom:** you wait for a message from Zalo, Teams… but the island does not pop up, or you see no notifications at all.

**What the check does:** sends a test notification to the island's notification center; checks whether the Notifications module is on; asks Windows whether notifications are being hidden (Do Not Disturb / Focus Assist, a full-screen app or a presentation); checks whether Windows lets the island read notifications; looks at whether you paused notifications, are in a meeting or focusing; checks failing Inbox sources.

| Code | Level | What the app says | How to fix |
| --- | --- | --- | --- |
| `moduleError` | Problem | The module is in an error state: {error} | Open Health & diagnostics for details, then turn the module off and on in Settings › Features. |
| `moduleOff` | Look | The Notifications module is off, so the island receives no notifications. | Turn on the Notifications module in Settings › Notifications. |
| `testOk` | OK | The test notification reached the island's notification center (look at the line that just appeared on the island). | — |
| `testFail` | Problem | The test notification did not reach the island's notification center. | Turn the Notifications module off and on. If it still fails, export a diagnostics bundle on the Health & diagnostics section. |
| `dndManual` | Look | You have paused notifications (Do Not Disturb): ordinary notifications are only counted, not shown. | Right-click the Agent Island tray icon and choose Turn notifications back on. |
| `dndHost` | Note | A module is holding Do Not Disturb (you are in a meeting, a call or focusing). | — |
| `focusSession` | Note | A focus session is running: ordinary notifications are swallowed or only counted. | — |
| `focusAssist` | Look | Windows has Do Not Disturb (Focus Assist) on: other apps' notifications are hidden, including the Windows notifications the island copies. | Open Windows Settings › System › Notifications and turn off Do Not Disturb (or allow the apps you need). |
| `winFullscreen` | Note | Windows sees a full-screen or presenting app and is holding back system notifications. | — |
| `winBusy` | Note | Windows treats the app in front as busy (usually full screen). | — |
| `winAccepts` | OK | Windows is showing notifications (not in Do Not Disturb). | — |
| `qnsUnknown` | Note | Windows' Do Not Disturb state could not be read (this part was skipped). | — |
| `accessOk` | OK | Windows lets the island read notifications. | — |
| `accessDenied` | Problem | Windows is BLOCKING the island from reading notifications (notification access was denied). | Open Windows Settings › Privacy & security › Notifications and allow apps to access your notifications. |
| `accessUnspecified` | Look | Windows has not granted the island permission to read notifications yet. | Open the permission page, allow Agent Island, then come back and press Check again. |
| `accessError` | Look | The Windows notification reader hit an error. | Turn “Mirror Windows notifications” off and on in Settings › Notifications; see also the Health & diagnostics section. |
| `accessPending` | Note | The Windows notification reader is starting or not running. | — |
| `mirrorOff` | Note | The island does not copy other apps' notifications (Zalo, Teams…) because that part is off. | Turn it on in Settings › Notifications (you must agree to the privacy notice). |
| `sourceBad` | Look | Inbox source “{label}” is {status}. | Open Settings › Notifications › Inbox to see the cause and the fix for that source. |
| `privacyBody` | Note | Privacy mode is on: the island shows only the app name, not the notification text. | — |

**Fix by hand:**

1. Turn on the **Notifications** module in Settings › Features, then turn on Windows notification mirroring in Settings › Notifications (off by default, needs your consent).
2. Open Windows Settings › System › Notifications and turn **Do Not Disturb** off (or allow the apps you need).
3. Open Windows Settings › Privacy & security › Notifications and allow apps to access your notifications.
4. Come back to this page and press **Check again**.

Limit: Windows does not let one app reply or press buttons for another; clicking a notification on the island only opens the app that sent it.

## 2. Hooks do not work

**Symptom:** you run Claude Code or Codex but the island sees no session.

**What the check does:** reads each supported agent's hook configuration and tells you whether it is installed and up to date; checks whether Node.js is available (hooks are Node scripts; on Windows without Node.js, the Claude Code and Codex hooks run with PowerShell); tries to connect to the hook server on `127.0.0.1` and the configured port; looks for events stuck in the spool file (`spool.ndjson`); tells you when the island last received an event from an agent. Agents whose command is not found on PATH are merged into one "Note" line and skipped, because you may still use them through a VS Code extension or an app.

| Code | Level | What the app says | How to fix |
| --- | --- | --- | --- |
| `moduleError` | Problem | The module is in an error state: {error} | Open Health & diagnostics for details, then turn the module off and on in Settings › Features. |
| `agentsOff` | Look | The Agents module is off, so the island does not show agents. | Turn on the Agents module in Settings › Features. |
| `serverDown` | Problem | The hook server is not listening on port {port}. | Change the port in Settings › About › Advanced and restart the app. Hooks read the port from config.json, so there is no need to reinstall them. |
| `serverOk` | OK | The hook server is listening on port {port}. | — |
| `nodeMissing` | Problem | Node.js was not found on PATH: hooks are Node scripts and will not run. | Install a current Node.js (nodejs.org; version 22 or newer is what is tested), reopen your terminal, then press Reinstall hook on the Assistant & agents page. On Windows, Claude Code and Codex only need Reinstall: the hook then runs with PowerShell. |
| `nodeFallback` | Note | No Node.js: the Claude Code and Codex hooks run with the PowerShell built into Windows. | — |
| `agentError` | Look | Could not read {name}'s hook configuration: {error} | Open the Assistant & agents page. If the configuration file has broken JSON, fix it by hand, then press Install. |
| `hookOutdated` | Look | {name}'s hook is out of date (the path or version changed). | Open the Assistant & agents page and press Reinstall. Agent sessions that are already open must be restarted to pick up the new hook. |
| `hookOk` | OK | {name}'s hook is installed and up to date. | — |
| `agentNotFound` | Note | No command found on PATH for {name} (skipped). If you use it through a VS Code extension or an app, still install the hook on the Assistant & agents page. | — |
| `hookMissing` | Look | No hook is installed for {name}. | Open the Assistant & agents page and press Install. Agent sessions that are already open must be restarted. |
| `spool` | Look | About {kb} KB of hook events are queued: the hook could not reach the app (app closed, wrong port or wrong token). | Check the port above. Queued events are read again the next time the app starts. |
| `noEvents` | Note | No event has arrived from an agent since the app opened. | — |
| `lastEvent` | OK | The latest agent event was {min} min ago; open sessions: {live}. | — |

**Fix by hand:**

1. Open **Settings › Assistant & agents** and press **Install** (or reinstall) for the agent you use. Sessions that are already open must be restarted to pick up the hook.
2. For Codex: after installing, open Codex, type `/hooks` and trust the Agent Island hooks (once).
3. No Node.js: on Windows, press Reinstall for Claude Code and Codex (the hooks then run with PowerShell). Other agents need a current Node.js (version 22 or newer is what is tested); reopen your terminal afterwards.
4. Spool is growing: hooks could not reach the app (app closed, wrong port, wrong token). Events are read again the next time the app starts; do not delete them by hand unless you are sure you do not need them.
5. Port is taken: change the port in Settings › About › Advanced, then restart the app. Hooks read the port from `config.json`, so no reinstall is needed.
6. For a deeper look: **Settings › About › Advanced › Health & diagnostics** has a diagnostics bundle (secrets redacted) to attach to a bug report.

## 3. Island is on the wrong screen

**Symptom:** the island sits on a secondary screen, ended up outside every screen after you unplugged a monitor or changed resolution, or is not on the screen you chose.

**What the check does:** reads the list of screens Windows reports, compares it with the screen you chose in Settings, and checks that the centre of the island window lies inside a real screen.

| Code | Level | What the app says | How to fix |
| --- | --- | --- | --- |
| `islandGone` | Problem | The island window does not exist. | Quit and reopen Agent Island. |
| `noDisplays` | Note | The list of screens could not be read. | — |
| `offscreen` | Problem | The island is outside every screen (a screen may have been unplugged or changed resolution). | Press Move the island to the right screen. |
| `chosenMissing` | Look | The screen you picked is gone; the island is using {now}. | Plug that screen back in, or pick another in Settings › General › Display. |
| `movedAway` | Look | The island should be on {expected} but is on {actual}. | Press Move the island to the right screen. |
| `onCursorDisplay` | OK | The island is on {name} (following the screen with the cursor), {w}×{h}, scale {scale}%. | — |
| `placedOk` | OK | The island is on {name}, {w}×{h}, scale {scale}%. | — |
| `manyDisplays` | Note | This PC has {n} screens: {list} (* marks the primary screen). | Change the island's screen in Settings › General › Display; change how screens are arranged in Windows Settings. |
| `islandHidden` | Note | The island is hidden right now (stepping aside for a full-screen app, hiding from a screenshot, or hidden by you). | — |

**Fix button:** **Put the island back on the right screen** asks the island to recompute its position, then the app re-checks.

**Fix by hand:** pick the screen in **Settings › General › Display**. If the screen you picked was unplugged, plug it back in or pick another one. Arrange screens in Windows Settings › System › Display.

## 4. Shortcut conflicts

**Symptom:** you press a shortcut and nothing happens.

**What the check does:** for every enabled global shortcut it checks that the combination is valid, that two functions do not share it, and asks Windows whether the combination is registered for Agent Island. If not, another app (often a screenshot tool, an input method or a recorder) is holding it. "Press Ctrl twice" is not a global shortcut, so it can never clash.

| Code | Level | What the app says | How to fix |
| --- | --- | --- | --- |
| `invalid` | Problem | The “{key}” shortcut has an invalid value: {acc}. | Set the combination again in Settings › Shortcuts. |
| `duplicate` | Problem | “{a}” and “{b}” use the same combination {acc}: only one of them works. | Change one of them in Settings › Shortcuts. |
| `taken` | Problem | {acc} (“{key}”) could not be registered because another app is using this combination. | Pick another combination in Settings › Shortcuts, or close the app holding it (often a screenshot tool or an input method). |
| `notRegistered` | Look | {acc} (“{key}”) is not registered with Windows right now. | Set the combination again in Settings › Shortcuts. If it still fails, restart the app. |
| `registeredOk` | OK | Shortcuts registered with Windows: {n}. | — |
| `noHotkeys` | Note | No global shortcut is turned on. | — |
| `doubleCtrl` | Note | Double-tap Ctrl is on (it uses its own helper process, not a global shortcut, so it cannot clash). | — |

**Fix by hand:** open **Settings › Shortcuts**, pick another combination (the defaults already avoid common Windows and app keys), or close the app that holds the key.

Note when testing on a PC that runs several Agent Island copies (for example an installed one and one run from source): they fight over the same combinations, so the one started later reports "could not be registered".

## 5. A game or full-screen app blocks the island

**Symptom:** the island disappears while you watch a video or play a game; or the opposite, the island covers a full-screen app.

**What the check does:** looks once at which app is in front (nothing is recorded), whether it is full screen, then compares that with whether the island is stepping aside, together with the "Hide when another app is full screen" switch (Settings › Appearance › Smart island, off by default), the exceptions list and Smart island mode (orb, auto-hide).

| Code | Level | What the app says | How to fix |
| --- | --- | --- | --- |
| `probeFail` | Look | The app in front could not be detected (PowerShell is blocked or too slow). | Check that PowerShell can run (security policy or antivirus); see the Health & diagnostics section. |
| `yielding` | Note | The island is stepping aside because {exe} is full screen. When it leaves full screen the island comes back by itself. | — |
| `mediaExempt` | Note | {exe} (a browser/video player) is full screen; the island stays visible because “Browsers and video players too” is off (the default). | — |
| `excepted` | Note | {exe} is full screen but is on the exceptions list, so the island does not step aside. | — |
| `exclusiveAvoidOff` | Look | {exe} is in exclusive full screen (a Direct3D game or a presentation) but “Hide when another app is full screen” is off: the island may be hidden behind it or cover it. | Turn on “Hide when another app is full screen” in Settings › Appearance › Smart island (off by default: the island always stays visible). |
| `avoidOff` | Note | {exe} is full screen; the island stays visible because “Hide when another app is full screen” is off (the default). | Turn on “Hide when another app is full screen” in Settings › Appearance › Smart island (off by default: the island always stays visible). |
| `exclusiveNotYielding` | Look | {exe} is in exclusive full screen but the island has not stepped aside (the game may be on a different screen from the island). | Windows does not let any window appear above an exclusive full-screen game. Switch the game to borderless windowed mode if you need to see the island or the orb. |
| `fullscreenNotYielding` | Look | {exe} is full screen but the island has not stepped aside (it may be on a different screen, or Smart island is holding the island). | Check “Hide when another app is full screen” and the exceptions list in Settings › Appearance › Smart island. |
| `noFullscreenNow` | OK | No full-screen app is blocking the island (the app in front: {exe}). | — |
| `selfForeground` | Note | The app in front right now is Agent Island itself (the Settings window holding the button you just pressed), so it cannot tell whether a game or another app is blocking the island. | — |
| `orbMode` | Note | Smart island is shrinking the island to an orb (gaming, or the assistant is talking). Click the orb to open it again. | — |
| `smartHidden` | Note | Smart island is hiding the island under a rule you set. | — |
| `avoidDisabled` | Note | “Hide when another app is full screen” is off: the island always stays visible, even when you watch a video or play full screen (the default). | — |

**Fix by hand:**

- Turn on **Hide when another app is full screen** in Settings › Appearance › Smart island (off by default).
- *Exclusive* full-screen games (Direct3D) cover every other window, including the island and the orb: switch the game to borderless windowed mode if you need to see the island.
- The island is an orb: click the orb to open it again; the rules live in Settings › Appearance › Smart island.

**Why there is a "Check in 5 seconds" button:** when you press a button in the Settings window, the Settings window is in front, so the probe sees Agent Island itself, not your game or video (the app reports `selfForeground` and does not claim "nothing is blocking"). Press **Check in 5 seconds**, switch to the game or app you want to test during the countdown, and the app probes at that moment.

## No automatic check button

The things below are outside what the app can check, so there is **no fake button**; follow the steps:

- **The assistant says you are not signed in:** run the command the app shows (`claude auth login` or `codex login`) in a terminal, then press "Check again" in the assistant.
- **An agent's `settings.json` or `hooks.json` has broken JSON:** the installer stops and reports the error without touching the file; fix the file by hand.
- **SmartScreen warns when installing:** the build is not code-signed yet; see [`docs/releases/PROCESS.md`](releases/PROCESS.md#kiểm-tra-bản-tải-về-dành-cho-người-dùng-cuối) (in Vietnamese).
- **Complete removal:** see "Uninstall" in the [README](../README.en.md).

## Clipboard history and Vietnamese input methods

**Symptom:** the clipboard history fills with fragments such as "á" or "iể" (source `UniKeyNT.exe`), or pasting gives the fragment you just typed instead of what you copied.

**Cause:** with **Luôn sử dụng clipboard cho unicode** (always use the clipboard for Unicode) turned on, UniKey types Vietnamese by putting each fragment on the real Windows clipboard and pasting it, and it does not put the old content back. Other input methods that type through the clipboard do the same.

**Fix:** in the UniKey control panel, untick **Luôn sử dụng clipboard cho unicode**. This is the only way to keep what Ctrl+V pastes.

Agent Island does not store text put on the clipboard by UniKey, EVKey, OpenKey, GoTiengViet or VietKey (recognised by process name), but it cannot stop an input method from overwriting the clipboard. Limits:

- If the source app name cannot be read (PowerShell blocked or too slow), fragments can still be stored.
- OpenKey with "Gửi từng phím" (send keys one by one) turned off writes to the clipboard without naming an owner, so it is not recognised. Turn that option back on.
- Text produced by the input method's own conversion tool is not added to the history either (your original copy stays).

## Live voice keeps listening and never answers

**Usual cause:** the PC is missing the **Microsoft Visual C++ 2015–2022 (x64)** runtime (for example `VCOMP140.DLL`), so the downloaded whisper.cpp recognizer cannot start (exit code `0xC0000135`).

**Fix:** the installer and the zip already include these libraries (`resources/vcrt`); the app copies them next to the recognizer by itself. If you still see the error (running from source without `npm run vcrt`, or antivirus removed a file), the live voice screen and **Settings › Assistant & Agent › Voice** report this with a **Fix now** button. The app downloads the installer from Microsoft's official link, checks its signature and runs it; Windows asks for permission before installing. Nothing is installed until you press the button.

## Still stuck?

Open **Settings › About › Advanced › Health & diagnostics**, export the diagnostics bundle (secrets redacted, you choose where to save it) and attach it to your report. Report security vulnerabilities privately as described in [`SECURITY.md`](../SECURITY.md).
