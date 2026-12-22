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
   - 一键重启悬浮窗：`{"action": "restart"}`。
   - 查看运行状态：`{"action": "status"}`。
2. 简要告知用户运行状态与操作方式（界面**无任何可见按钮**，全透明仅显示小宠与 4 个 20px 额度圆环）：
   - **默认显隐与精简模式**：支持右键菜单或侧边栏切换三种显示模式：**桌宠悬浮（默认）**、**桌宠 + 菜单栏/托盘**、**仅菜单栏/托盘精简模式**；macOS 顶栏显示如 `G78% C22%`，Windows 托盘悬停显示余量；重启 Antigravity 后若上次开着会自动恢复。
   - **自适应与后台刷新**：任务运行中每 `30` 秒刷新、任务结束立即刷新、空闲每 `5` 分钟刷新；窗口隐藏时低频每 `15` 分钟后台刷新（开启「暂停动画（省电）」时一并暂停，可通过 `QUOTA_HUD_BG_REFRESH_SEC` 配置）；与 MCP 服务共享 `last-snapshot.json` 缓存避免重复调用 CLI。
   - **预警与通知**：支持低额度预警（`10% / 15% / 20%` 与服务端/面板完全同步）、**按消耗速度提前预警**（预计重置前耗尽且 ETA ≤ 30 分钟时每周期提前提醒一次）以及 Gemini 额度重置恢复提醒。
   - **右键 / 状态栏菜单**：一级菜单包含：手动刷新额度、`设置 ▸`、复制诊断信息、重启悬浮窗、关闭悬浮窗（侧边栏顶部也提供一键「重启悬浮窗」按钮），全部偏好收进 `设置 ▸` 二级子菜单：形象切换（`黄色奶龙（默认）` / `Gemini 彩色奶龙`）、显示模式、悬浮窗大小（小 80% / 中 100% / 大 125%）、始终置顶、暂停动画（省电）、低额度与消耗预警开关、预警阈值、语言切换（跟随系统 / 中文 / English）、以及 `试看动画 ▸`（工作 / 努力打工 ≥2 任务 / 虚弱 / 死亡）。
   - **双形象、努力打工与自定义圆环**：侧边栏设置区提供带缩略图的形象切换卡片与 4 圆环映射配置；并行运行 ≥2 个任务时小宠进入极速狂敲的「努力打工」状态（飞汗、火花与速度线）；同时支持拖拽拎起摆动、空闲单击大笑/奶蛙摇、连点红温、虚弱与 0% 倒地倒计时动画。
