---
name: check-quota
description: >-
  Check current Google Antigravity remaining model quotas, reset times, usage
  trends, and AI credits using Long-tigravity. Use when the user invokes
  /check-quota or asks about remaining quota, usage limits, or AI credits.
---

# Check Antigravity Quota (`Long-tigravity`)

当用户调用 `/check-quota` 或询问当前 Antigravity 剩余额度、重置时间、消耗趋势、会话消耗排行、AI Credits 时，按以下流程执行：

1. **按需单次调用 MCP 工具**（禁止循环轮询）：
   - 默认调用 `long-tigravity_quota` 服务器上的 `open_quota_panel`，在侧边栏（`aux_pane`）展示交互式额度、消耗趋势、近 7 天会话消耗估算排行（Top 5）、中英文切换与圆环槽位配置面板。
   - 若仅作为 Agent 在启动大型任务前静默评估余量与是否需要切换模型，优先调用无界面的 `get_quota_status`（返回精简 JSON 与 `recommendation`：`ok` / `conserve` / `switch_model`）。
   - 如果用户明确要求“悬浮窗显示”，改为调用 `toggle_floating_hud`（`{"action": "show"}`）。
   - 如果用户明确要求“只在对话中展示”、“内联展示”或当前运行在纯 CLI 终端（无图形侧边栏），改为调用 `check_quota_inline`。
   - 如果用户明确要求查看示例/调试排版，传参 `{"preview": true}`；明确要求强制刷新，传参 `{"forceRefresh": true}`。
2. **安全总结输出**：
   - 基于工具返回的真实 `content` 与 `structuredContent` 回答，不要编造未出现的数值。
   - 简要列出：订阅方案（如有）、AI Credits 余额（如有）、各模型分组的剩余百分比、相对重置倒计时与消耗速率/预计耗尽时间（如有）；若返回缓存或冷却提示，如实说明。
   - 若返回 `cli_missing` / `auth_required` / `api_key_mode`，给出安装或登录提示，并可引导点击「预览示例界面效果」。
