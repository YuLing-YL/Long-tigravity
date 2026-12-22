<div align="center">

<img src="long-tigravity/assets/logo.png" width="84" height="84" alt="Long-tigravity Logo" />

# Long-tigravity

**An animated desktop pet & real-time quota monitor plugin for Google Antigravity 🐉**

[![Platform](https://img.shields.io/badge/Platform-macOS%20%7C%20Windows-38bdf8?style=flat-square)](#quick-install)
[![CI](https://github.com/YuLing-YL/Long-tigravity/actions/workflows/ci.yml/badge.svg)](https://github.com/YuLing-YL/Long-tigravity/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/YuLing-YL/Long-tigravity?style=flat-square&color=2563eb)](https://github.com/YuLing-YL/Long-tigravity/releases)
[![Stars](https://img.shields.io/github/stars/YuLing-YL/Long-tigravity?style=flat-square&color=fb923c)](https://github.com/YuLing-YL/Long-tigravity/stargazers)
[![License](https://img.shields.io/badge/License-MIT-d97706?style=flat-square)](LICENSE)

[简体中文](README.md) · **English**

<br />

<img src="docs/assets/hero-demo.gif" width="460" alt="Long-tigravity Desktop Pet and Quota Rings Demo" />

<br />

[🚀 Quick Install](#-quick-install) · [🎭 Animations & Tricks](#-animations--interactive-tricks) · [📊 Quota Monitor](#-four-ring-quota-monitor) · [🔒 Privacy](#-privacy--security) · [📚 Docs](#-documentation)

</div>

---

## ✨ Highlights

| <div align="center">🐾 Borderless Native Pet</div> | <div align="center">⌨️ Codes Right Alongside You</div> | <div align="center">📊 4-Ring Quota Monitor</div> |
| :--- | :--- | :--- |
| Zero permanent buttons, zero Dock/taskbar clutter—automatically floats only when Antigravity is in the foreground (or pin always on top). | Senses active runs to put on a suit and type at a desk (faster with concurrent tasks), then changes back to casual wear when done. | Minimal `20px` quota rings with `≤15%` red alerts, plus `/check-quota` sidebar sparklines and depletion estimates. |

---

## 🚀 Quick Install

> [!TIP]
> No need to type terminal commands! Paste this single prompt into your **Google Antigravity** chat and it will detect macOS or Windows and set everything up:

```text
Please install and enable the Long-tigravity plugin from https://github.com/YuLing-YL/Long-tigravity by running the install script for my OS (install.sh on macOS or install.ps1 on Windows), and remind me to restart Antigravity once done.
```

**3-Step Quick Start:**
**① Send the prompt above to install** → **② Restart Antigravity once** → **③ Send `/quota-hud` to wake up the pet** (or `/check-quota` for the sidebar trend panel)

<details>
<summary>🛠️ Manual CLI Install (macOS / Windows)</summary>

If you have already cloned this repository, run the setup script from the repo root:

**macOS:**
```bash
chmod +x install.sh && ./install.sh
```

**Windows (PowerShell):**
```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

After installation, restart Antigravity once and type `/quota-hud` to launch the floating HUD. See the [Installation Guide](docs/installation.md) for prerequisites, strict validation (`agy plugin validate --strict`), and troubleshooting.

</details>

---

## 🎭 Animations & Interactive Tricks

<table>
  <tr>
    <td align="center" width="25%"><img src="src/hud/pet/idle_laugh_3.png" width="110" alt="Belly Laugh" /><br /><b>Belly Laugh</b></td>
    <td align="center" width="25%"><img src="src/hud/pet/idle_dance_3.png" width="110" alt="Frog Dance" /><br /><b>Frog Dance</b></td>
    <td align="center" width="25%"><img src="src/hud/pet/work_type_1.png" width="110" alt="Suited Coding" /><br /><b>Suited Coding</b></td>
    <td align="center" width="25%"><img src="src/hud/pet/work_redhead.png" width="110" alt="Overheated" /><br /><b>Overheated 💢</b></td>
  </tr>
  <tr>
    <td align="center" width="25%"><img src="src/hud/pet/idle_drag.png" width="110" alt="Drag & Swing" /><br /><b>Drag & Swing</b></td>
    <td align="center" width="25%"><img src="src/hud/pet/idle_zen.png" width="110" alt="Zen Meditation" /><br /><b>Zen Meditation</b></td>
    <td align="center" width="25%"><img src="src/hud/pet/idle_arms.png" width="110" alt="Crossed Arms" /><br /><b>Crossed Arms</b></td>
    <td align="center" width="25%"><img src="src/hud/pet/idle_kungfu.png" width="110" alt="Kung-Fu Stance" /><br /><b>Kung-Fu Stance</b></td>
  </tr>
  <tr>
    <td align="center" width="25%"><img src="src/hud/pet/idle_weak_1.png" width="110" alt="Exhausted Idle" /><br /><b>Exhausted Idle 😮‍💨</b></td>
    <td align="center" width="25%"><img src="src/hud/pet/work_weak_1.png" width="110" alt="Exhausted Coding" /><br /><b>Exhausted Coding 💦</b></td>
    <td align="center" width="25%"><img src="src/hud/pet/idle_weak_drag.png" width="110" alt="Weak Drag (Casual)" /><br /><b>Weak Drag (Casual)</b></td>
    <td align="center" width="25%"><img src="src/hud/pet/suit_weak_drag.png" width="110" alt="Weak Drag (Suit)" /><br /><b>Weak Drag (Suit)</b></td>
  </tr>
  <tr>
    <td align="center" colspan="4"><img src="src/hud/pet/suit_dead.png" width="120" alt="Quota Exhausted (0%)" /><br /><b>Quota Exhausted (0%) 💀</b></td>
  </tr>
</table>

| Action | Pet Reaction |
| :--- | :--- |
| **Idle click** | 50/50 random lock on **Belly Laugh** (5 frames) or **Frog Dance** (6 frames)—extra clicks will not interrupt it mid-animation |
| **Click ≥ 4× within 4.5s** | Triggers **Angry Redhead** mode with rising steam and `💢` |
| **Left-click & drag** | Switches to dangling pose with 60fps damped pendulum physics and a bouncy landing on release |
| **25–30s idle** | Randomly snaps into an idle surprise: **Zen Meditation**, **Crossed Arms**, or **Kung-Fu Stance** |
| **Poke while working** | Doubles typing speed with annoyed horizontal jitter; repeated pokes trigger **Working Redhead** |
| **Gemini quota ≤ threshold (default 15%)** | Enters **Weak / Exhausted** mode: pale drained head, heavy panting sway, tired mist, slow exhausted typing while working, and exhausted dangling poses (casual & suited) when dragged—threshold switchable (`10% / 15% / 20%`) via right-click menu |
| **Gemini quota hits 0%** | Plays a collapse sequence (`dizzy stagger → backward fall → suit_dead`), hiding the 4 bottom rings on landing and showing a live per-second reset countdown above (prioritizes weekly reset if 0%, else 5h reset); on recovery, plays `push up off the ground → stand up & unsuit to recover` and restores the 4 rings; clicking twitches with `💀`, dragging lifts with `suit_weak_drag`, and running a Claude task temporarily gets up into weak-working mode with the 4 rings visible |
| **2+ concurrent tasks** | Enters **Overdrive Coding** mode: turbo typing cadence (`~78ms` for 2 tasks, `~58ms` for 3+), lean-in grinding motion, subtle glow, flying sweat `💦`, keyboard sparks `⚡✨`, and speed lines |
| **Right-Click / `Control + Left-Click`** | Streamlined 4-item menu (`Refresh Quota`, `Settings ▸`, `Copy Diagnostics`, `Quit HUD`); all toggles live inside `Settings ▸`, including Appearance (**Yellow Nailong / Gemini Rainbow Nailong**), Display Mode, HUD Size, Always on Top, Pause Animations, Alerts & Threshold, Language, and `Preview Animations ▸` (including Overdrive) |

---

## 📊 Four-Ring Quota Monitor

![G 5h](https://img.shields.io/badge/Gemini%205h-Sky%20Blue-38bdf8?style=flat-square)
![G Weekly](https://img.shields.io/badge/Gemini%20Weekly-Cobalt%20Blue-2563eb?style=flat-square)
![C 5h](https://img.shields.io/badge/3P%2FClaude%205h-Bright%20Orange-fb923c?style=flat-square)
![C Weekly](https://img.shields.io/badge/3P%2FClaude%20Weekly-Deep%20Amber-d97706?style=flat-square)

- **Smart Adaptive & Background Refresh**: Refreshes every **30s** while tasks run, **immediately** when a task finishes, and every **5m** when idle; slows to every **15m** while hidden (paused in low-power mode) and shares `last-snapshot.json` cache with the MCP server.
- **Hover Details & Menu Bar / Tray Mode**: Hover any `20px` ring for exact %, reset countdown, and **AI Credits balance**; switch between **Floating Pet**, **Pet + Menu Bar/Tray**, and **Menu Bar/Tray Only** (macOS displays e.g. `G78% C22%`, Windows updates tray tooltip).
- **Unified Alerts, Predictive Burn Warning & Recovery**: One threshold (`10% / 15% / 20%`) synced across HUD, sidebar, and MCP via `hud-state.json`, plus predictive **fast-burn alerts** when ETA ≤ 30m before reset and recovery notifications when Gemini resets.
- **Sidebar Panel & Agent Status Tool**: `/check-quota` offers **24h / 7d** sparklines, **7d Top 5 estimated session usage ranking**, **custom 4-ring mapping** (with auto-fill for new model groups), **Chinese / English toggle**, and **JSON / CSV** export; headless `get_quota_status` returns compact JSON with `recommendation` (`ok` / `conserve` / `switch_model`) for agents.
- **Auto-Restore Across Restarts**: Remembers whether the floating HUD was open and restores it automatically next time Antigravity starts.

---

## 🔒 Privacy & Security

> [!NOTE]
> **100% Local Execution**: Built strictly on official Google Antigravity Plugin, MCP App, and Lifecycle Hooks specifications. All quota and session data comes directly from local `agy usage --json` and `ConversationService`—zero third-party uploads, zero telemetry, and zero authentication bypasses.

---

<details>
<summary>⚙️ Technical Architecture (Native HUD & Hook Details)</summary>

- **macOS Native HUD**: Powered by Swift `NSPanel + WKWebView` with per-pixel transparency, zero Dock icon clutter, and automatic foreground tracking.
- **Windows Native HUD**: Powered by .NET 8 WPF `WebView2CompositionControl` with DirectComposition per-pixel transparency and no taskbar entry.
- **Non-Blocking Activity Tracking**: Combines `PreInvocation` / `Stop` hooks with local `ConversationService` polling to speed up typing when `>= 2` tasks run concurrently.

</details>

<details>
<summary>📁 Project Structure</summary>

```text
.
├── README.md                    # Chinese README
├── README.en.md                 # English README
├── install.sh                   # macOS build, test & symlink installer
├── install.ps1                  # Windows build / prebuilt HUD downloader & installer
├── .github/workflows/           # macOS + Windows CI & Release automation
├── docs/
│   ├── assets/hero-demo.gif     # Hero animated demo GIF
│   ├── architecture.md          # Architecture, refresh scheduler & safe hooks
│   ├── customization.md         # Custom sprites, colors & WebP pipeline guide
│   └── installation.md          # Detailed install, upgrade & troubleshooting
├── src/
│   ├── server.mjs               # Cross-platform MCP server, state & HUD lifecycle
│   ├── activity-hook.mjs        # Non-blocking PreInvocation / Stop hook handler
│   ├── quota-provider.mjs       # agy usage --json parser, cache & cooldown guard
│   ├── history-store.mjs        # Local sampling history & depletion ETA estimator
│   ├── ui/                      # Sidebar & inline MCP App views (with sparklines)
│   └── hud/
│       ├── hud.html / hud.css   # Shared transparent frontend, state machine & WebP sprites
│       ├── mac/                 # macOS Swift (NSPanel + WKWebView) native host
│       ├── win/                 # Windows .NET 8 WPF + WebView2 native host
│       ├── pet/                 # 39 transparent sprite PNGs (idle/work/weak/dead)
│       └── pet-raw/             # Raw reference images & extracted frames
├── scripts/
│   ├── build.mjs                # Unified esbuild / swiftc / dotnet / WebP bundler
│   └── sprites/                 # Offline Swift cutout & transition extraction scripts
├── test/                        # Unit & MCP smoke tests
└── long-tigravity/              # Antigravity plugin bundle (plugin.json/hooks/skills)
```

</details>

---

## 📚 Documentation

- [中文文档 (README.md)](README.md)
- [Installation & Troubleshooting](docs/installation.md)
- [Customization & Sprite Pipeline](docs/customization.md)
- [Architecture Overview](docs/architecture.md)

---

## ⭐ Star History

<a href="https://www.star-history.com/#YuLing-YL/Long-tigravity&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=YuLing-YL/Long-tigravity&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=YuLing-YL/Long-tigravity&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=YuLing-YL/Long-tigravity&type=Date" />
 </picture>
</a>

---

## 📜 License

Licensed under the [MIT License](LICENSE).
