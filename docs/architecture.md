# 架构与刷新调度说明

## 1. 组件拓扑

```text
Antigravity Host (macOS / Windows)
  ├── Lifecycle Hooks (long-tigravity/hooks.json)
  │     ├── PreInvocation ──▶ dist/activity-hook.cjs start ─┐
  │     └── Stop          ──▶ dist/activity-hook.cjs stop  ─┼─▶ $PLUGIN_DATA/activity.json
  │                                                         │     (active sessions + fresh LS URL/Token)
  ├── MCP Server (long-tigravity/mcp_config.json)           │
  │     └── dist/server.cjs                                 │
  │           ├── read/write $PLUGIN_DATA/hud-state.json (重启自动恢复)
  │           ├── read/write $PLUGIN_DATA/history.json   (历史采样 + 耗尽估算)
  │           └── spawn detached ──▶ OS Native HUD ─────────┘
  │
  └── Native Floating HUD (Shared dist/hud.html + quota-fetcher.cjs + WebP sprites)
        ├── macOS: Swift (src/hud/mac/QuotaHud.swift -> dist/quota-hud)
        │     ├── NSPanel + WKWebView + NSMenu + osascript alerts
        │     └── window.webkit.messageHandlers.hud bridge
        └── Windows: C# .NET 8 WPF (src/hud/win/* -> dist/quota-hud.exe)
              ├── Window(AllowsTransparency) + WebView2CompositionControl
              ├── Win32 GetForegroundWindow/GetCursorPos + WPF ContextMenu + NotifyIcon alerts
              └── window.chrome.webview.postMessage bridge
```

## 2. 跨平台共享层与系统适配层

- **零重复 UI 与动画逻辑**：四圆环渲染、本地 30 秒倒计时更新、所有 39 张 3D WebP 动作贴图、单击大笑/奶蛙摇状态机以及 60fps 阻尼拖拽钟摆物理全部位于同一份 `dist/hud.html` 中。
- **双桥接消息分发**：`hud.html` 的 `postToHost()` 同时兼容 macOS `WKWebView`（`window.webkit.messageHandlers.hud`）与 Windows `WebView2`（`window.chrome.webview`）；原生侧下发状态统一调用同一组 `window.__set*` / `window.__applyBase64Quota` 接口。
- **进程与文件系统兼容**：`src/server.mjs` 根据 `process.platform` 自动切换 `quota-hud` vs `quota-hud.exe`、`ps` vs `tasklist`、`kill` vs `taskkill`；`src/quota-provider.mjs` 在 Windows 上同时识别 `.exe / .cmd / .bat` 与 `;` 分隔 `PATH`。

## 3. 为什么不会误阻塞 Agent

插件中的 `hooks.json` **严格只挂载 `PreInvocation` 与 `Stop`**，绝不使用 `PreToolUse`：
- `PreInvocation` 返回 `{}`（不改写提示词、不注入干扰步骤）
- `Stop` 返回 `{"decision":"allow"}`（绝不阻止对话结束）
- 所有文件读写包在 fail-open 的 `try/catch` 内且 stdin 读取带 150ms 超时，磁盘锁或原子重命名冲突会自动降级写入，绝不阻塞 Antigravity 正常运行。

## 4. 工作状态自动重连设计

早期悬浮窗在 Antigravity 重启后如果继续沿用旧进程继承的 `ANTIGRAVITY_LS_ADDRESS` / `ANTIGRAVITY_CSRF_TOKEN` 会导致轮询失效。现在 `activity-hook.cjs` 与 `server.cjs` 每次触发都会将最新的 LS 连接地址和 CSRF Token 写入 `activity.json`；macOS 与 Windows 原生悬浮窗每 2 秒轮询都会优先读取最新连接信息查询 `ListConversations`，并在连接不可达时平滑回退到 `active` 会话计数。
