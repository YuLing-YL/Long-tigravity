---
name: quota-hud
description: >-
  Start, stop, or inspect the Long-tigravity floating desktop pet & quota HUD
  over Antigravity on macOS and Windows. Use when the user runs /quota-hud or
  asks to show, hide, or check the floating pet/quota window.
---

# Long-tigravity Floating Pet HUD (`/quota-hud`)

当用户调用 `/quota-hud` 或要求“打开悬浮窗”、“关闭悬浮窗”、“查看悬浮窗状态”时执行：

1. 调用 `long-tigravity_quota` 服务器上的 `toggle_floating_hud` 工具：
   - 打开 / 启动悬浮窗：`{"action": "show"}`（默认）。
   - 关闭 / 隐藏悬浮窗：`{"action": "hide"}`。
   - 查看运行状态：`{"action": "status"}`。
2. 简要告知用户运行状态与最新操作方式（界面**无任何可见按钮**，全透明仅显示小宠与 4 个 20px 额度圆环）：
   - **默认显隐**：仅在 Antigravity 为当前活跃窗口时自动显示，切走自动隐藏；重启 Antigravity 后若上次开着悬浮窗会自动恢复。
   - **自动刷新**：任务运行中每 `30` 秒刷新一次，任务结束时立即刷新一次，空闲时每 `5` 分钟刷新一次（悬停圆环显示百分比、倒计时与 AI Credits 余额；失败时保留上次有效状态并提示过期；支持低额度预警与恢复通知）。
   - **右键菜单**：在悬浮窗任意位置**右键**（或 `Control + 左键`）打开原生菜单：手动刷新额度、悬浮窗大小（小 80% / 中 100% / 大 125%）、始终置顶、暂停动画（省电）、低额度提醒开关、预警阈值切换（`10% / 15% / 20%`）、试看工作动画、试看虚弱状态、试看死亡状态、复制诊断信息、关闭悬浮窗。
   - **桌宠互动与拖拽**：任意位置按住拖拽会变成拎起悬空摇摆、松手回弹；空闲单击随机锁定「捧腹大笑」或「奶蛙摇」，连点 ≥4 次红温生气；长时间不动随机切换「盘腿打坐 / 抱臂 / 马步出掌」；工作中穿西装敲键盘，多任务并发更快，点击会不耐烦或打工红温；Gemini（5h 或周）额度 `≤ 阈值`（默认 `15%`）时进入虚弱状态（脑袋发白、待机微喘晃动、工作慢速疲惫打字、拖拽也呈虚弱拎起）；当 Gemini 5h 或周额度清零（`0%`）时播放倒下动画、隐藏下方 4 圆环并在上方逐秒显示重置倒计时（若期间切换 Claude 跑任务则撑地起身恢复虚弱工作与 4 圆环）。
