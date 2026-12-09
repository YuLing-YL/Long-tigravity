# Long-tigravity

[中文文档](README.md) · [Installation Guide](docs/installation.md) · [Customization Guide](docs/customization.md) · [Architecture](docs/architecture.md)

**Long-tigravity** is an open-source **Google Antigravity (macOS & Windows)** plugin featuring a transparent animated 3D desktop pet and four minimal quota rings—without ever leaving clutter or permanent buttons on your screen.

---

## One-Sentence Install (Send to Antigravity)

Copy and send this single sentence to your **Google Antigravity** chat (replace `<REPO_URL>` with your GitHub repository URL) and Antigravity will detect your OS and install everything automatically:

> Please install and enable the **Long-tigravity** Antigravity plugin from `<REPO_URL>`: clone the repo, run `chmod +x install.sh && ./install.sh` on macOS or `powershell -ExecutionPolicy Bypass -File .\install.ps1` on Windows to build and mount it, verify with `agy plugin validate --strict` if `agy` is available, and remind me to restart Antigravity so I can run `/quota-hud`.

Or run manually after cloning:

**macOS:**
```bash
chmod +x install.sh && ./install.sh
```

**Windows (PowerShell):**
```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

After installation, restart Antigravity once and type `/quota-hud` to wake up your desktop pet.

---

## Highlights

- **Cross-Platform Borderless Floating Pet HUD**: Powered by native Swift `NSPanel + WKWebView` on macOS and native .NET 8 WPF `WebView2CompositionControl` on Windows (per-pixel transparent DirectComposition, no Dock/taskbar clutter). Automatically appears only when Antigravity is the active foreground window unless pinned.
- **Live Task State & Multi-Task Speedup**: Combines non-blocking `PreInvocation` / `Stop` hooks with local `ConversationService` polling so the pet puts on a suit and types at a desk whenever Antigravity runs tasks (typing faster when `>= 2` tasks run concurrently), then changes back to casual wear when finished.
- **Playful Physics & Interactions**:
  - **Idle click**: Randomly locks either a 5-frame **belly laugh** or a 6-frame **dancing groove** (~2.6s). Extra clicks before it finishes will not cut it off; clicking `>= 4` times within 4.5s triggers **angry red-head mode** with rising steam and `💢`.
  - **Idle surprises**: Every 25–30s without interaction, randomly snaps into **cross-legged meditation**, **crossed arms**, or **kung-fu stance**.
  - **Drag & swing physics**: Grab anywhere to pick the pet up (casual or suited dangling pose!) with a 60fps damped pendulum swing and a bouncy landing when released.
  - **Working click**: Poke while typing for annoyed frantic typing (escalating to fiery redhead if poked repeatedly).
- **Minimal 20px Quota Rings & Smart Refresh**:
  - Fixed color-grouped rings for `[Gemini 5h]`, `[Gemini Weekly]`, `[3P/Claude 5h]`, and `[3P/Claude Weekly]`. Hover any ring to inspect the exact percentage and live-ticking reset countdown.
  - Refreshes every **30s** while tasks run, **immediately** when a task ends, and every **5m** when idle. Optional native macOS/Windows system notifications when any bucket drops `<= 15%`.
- **Native Right-Click Menu** (`Right-Click` or `Control + Left-Click`):
  - Refresh quota now
  - HUD size (`Small 80%` / `Medium 100%` / `Large 125%`)
  - Always on top
  - Pause animations (power-saving)
  - Low-quota notifications (`<= 15%`)
  - Preview work mode / Close HUD
- **MCP App Side Panel with Usage Trends**: `/check-quota` opens the native sidebar card view with inline SVG sparklines and estimated depletion time calculated from local samples.
- **Auto-Restore Across Restarts**: Remembers whether the floating HUD was open and restores it automatically next time Antigravity starts.

---

## Documentation

- [中文说明 (README.md)](README.md)
- [Installation & Troubleshooting](docs/installation.md)
- [Customization & Sprite Pipeline](docs/customization.md)
- [Architecture Overview](docs/architecture.md)

Licensed under the [MIT License](LICENSE).
