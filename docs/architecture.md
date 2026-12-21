# 架构与刷新调度说明

## 1. 组件拓扑

```text
Antigravity Host (macOS / Windows)
  ├── Lifecycle Hooks (long-tigravity/hooks.json)
  │     ├── PreInvocation ──▶ dist/activity-hook.cjs start ─┐
  │     └── Stop          ──▶ dist/activity-hook.cjs stop  ─┼─▶ $PLUGIN_DATA/activity.json
  │                                                         │     (active sessions + session metadata + LS URL/Token)
  ├── MCP Server (long-tigravity/mcp_config.json)           │
  │     └── dist/server.cjs                                 │
  │           ├── read/write $PLUGIN_DATA/hud-state.json    │ (read-merge-write 偏好同步)
  │           ├── read/write $PLUGIN_DATA/last-snapshot.json│ (跨进程共享 30s 缓存)
  │           ├── read/write $PLUGIN_DATA/history.json      │ (历史采样 + 耗尽估算 + 会话归因排行)
  │           ├── Agent tool: get_quota_status              │ (无界面精简 JSON + 切换模型建议)
  │           └── spawn detached ──▶ OS Native HUD ─────────┘
  │
  └── Native Floating HUD / Menu Bar / Tray (Shared dist/hud.html + quota-fetcher.cjs + WebP sprites)
        ├── macOS: Swift (src/hud/mac/QuotaHud.swift -> dist/quota-hud)
        │     ├── NSPanel + WKWebView + NSStatusItem + NSMenu + osascript alerts
        │     └── window.webkit.messageHandlers.hud bridge
        └── Windows: C# .NET 8 WPF (src/hud/win/* -> dist/quota-hud.exe)
              ├── Window(AllowsTransparency) + WebView2CompositionControl
              ├── Win32 GetForegroundWindow/GetCursorPos + WPF ContextMenu + NotifyIcon/ContextMenuStrip
              └── window.chrome.webview.postMessage bridge
```

## 2. 跨平台共享层与系统适配层

- **零重复 UI 与动画逻辑**：四圆环渲染（支持自定义槽位绑定与新分组自动补位）、本地 30 秒倒计时更新、所有 39 张 3D WebP 动作贴图、单击大笑/奶蛙摇状态机、60fps 阻尼拖拽钟摆物理以及中英双语文案全部位于同一份 `dist/hud.html` 与 `src/hud/hud-core.mjs` 中。
- **共享状态与缓存文件**：
  - `hud-state.json`：统一存放 `desiredOpen`、`lowThreshold`、`displayMode`（`pet` / `both` / `tray`）、`locale`（`auto` / `zh` / `en`）、`gaugeSlots`，MCP 服务端、侧边栏 UI 与 macOS/Windows 原生 HUD 均采用 **read-merge-write** 更新并监听 mtime 自动热重载。
  - `last-snapshot.json`：MCP 服务与 `quota-fetcher.cjs` 共享的 30 秒有效快照缓存，定时刷新不传 `--force`，显著降低重复 `agy usage` 调用。
  - `history.json`：保存 7 天采样点与 `conversations` 估算消耗排行（带 `resetAt` 5 分钟周期容差与非忙等 `Atomics.wait` 文件锁；锁超时跳过写入而不损坏文件）。
- **自适应与后台低频刷新**：
  - 窗口可见或处于 `tray` 精简模式：任务中 `QUOTA_HUD_WORKING_REFRESH_SEC`（默认 `30s`）、空闲 `QUOTA_HUD_REFRESH_SEC`（默认 `300s`）、任务结束立即刷新。
  - 窗口隐藏（且非 `tray` 模式）：若未开启「暂停动画（省电）」，按 `QUOTA_HUD_BG_REFRESH_SEC`（默认 `900s` / 15 分钟）低频刷新，确保低额度/快消耗预警与历史曲线不断档。
- **双桥接消息分发**：`hud.html` 的 `postToHost()` 同时兼容 macOS `WKWebView` 与 Windows `WebView2`；原生侧统一调用 `window.__set*` / `window.__applyBase64Quota` / `window.__setLocale` / `window.__setCustomSlots` 接口。

## 3. 为什么不会误阻塞 Agent

插件中的 `hooks.json` **严格只挂载 `PreInvocation` 与 `Stop`**，绝不使用 `PreToolUse`：
- `PreInvocation` 返回 `{}`（不改写提示词、不注入干扰步骤）
- `Stop` 返回 `{"decision":"allow"}`（绝不阻止对话结束）
- 所有文件读写包在 fail-open 的 `try/catch` 内且 stdin 读取带 150ms 超时，绝不阻塞 Antigravity 正常运行。

## 4. 工作状态自动重连设计

`activity-hook.cjs` 与 `server.cjs` 每次触发都会将最新的 LS 连接地址和 CSRF Token 写入 `activity.json`；macOS 与 Windows 原生悬浮窗每 2 秒轮询优先读取最新连接信息查询 `ListConversations`（`pageSize: 50`），连接不可达时平滑回退到 `active` 会话计数。
