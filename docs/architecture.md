# 架构与刷新调度说明

## 1. 组件拓扑

```text
Antigravity Host
  ├── Lifecycle Hooks (long-tigravity/hooks.json)
  │     ├── PreInvocation ──▶ dist/activity-hook.cjs start ─┐
  │     └── Stop          ──▶ dist/activity-hook.cjs stop  ─┼─▶ $PLUGIN_DATA/activity.json
  │                                                         │     (active sessions + fresh LS URL/Token)
  ├── MCP Server (long-tigravity/mcp_config.json)           │
  │     └── dist/server.cjs                                 │
  │           ├── read/write $PLUGIN_DATA/hud-state.json (重启自动恢复)
  │           ├── read/write $PLUGIN_DATA/history.json   (历史采样 + 耗尽估算)
  │           └── spawn detached ──▶ dist/quota-hud ──────┘
  │
  └── Native Floating HUD (src/hud/QuotaHud.swift -> dist/quota-hud)
        ├── NSPanel (borderless, nonactivating, transparent, no dock icon)
        ├── NSMenu right-click controller & macOS osascript low-quota alerts
        ├── 2s task state poller (prefers fresh activity.json LS URL -> ConversationService/ListConversations -> active fallback)
        ├── Smart quota scheduler (working: 30s / task-end: immediate / idle: 300s)
        └── WKWebView (dist/hud.html with WebP embedded sprites + 60fps drag pendulum)
```

## 2. 为什么不会误阻塞 Agent

插件中的 `hooks.json` **严格只挂载 `PreInvocation` 与 `Stop`**，绝不使用 `PreToolUse`：
- `PreInvocation` 返回 `{}`（不改写提示词、不注入干扰步骤）
- `Stop` 返回 `{"decision":"allow"}`（绝不阻止对话结束）
- 所有文件读写包在 fail-open 的 `try/catch` 内且 stdin 读取带 150ms 超时，哪怕磁盘异常也不会影响 Antigravity 正常运行。

## 3. 工作状态自动重连设计

早期悬浮窗在 Antigravity 重启后如果继续沿用旧进程继承的 `ANTIGRAVITY_LS_ADDRESS` / `ANTIGRAVITY_CSRF_TOKEN` 会导致轮询失效。现在 `activity-hook.cjs` 与 `server.cjs` 每次触发都会将最新的 LS 连接地址和 CSRF Token 原子写入 `activity.json`；原生悬浮窗每次轮询都会优先读取最新连接信息再去查询 `ListConversations`，并在连接失败时平滑回退到 `active` 会话计数，从而彻底解决「工作时不切西装」的问题。
