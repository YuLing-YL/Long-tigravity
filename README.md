<div align="center">

<img src="long-tigravity/assets/logo.png" width="84" height="84" alt="Long-tigravity Logo" />

# Long-tigravity

**会帮你打工的 Google Antigravity 桌面小宠与额度监控插件 🐉**

[![Platform](https://img.shields.io/badge/Platform-macOS%20%7C%20Windows-38bdf8?style=flat-square)](#快速安装)
[![CI](https://github.com/YuLing-YL/Long-tigravity/actions/workflows/ci.yml/badge.svg)](https://github.com/YuLing-YL/Long-tigravity/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/YuLing-YL/Long-tigravity?style=flat-square&color=2563eb)](https://github.com/YuLing-YL/Long-tigravity/releases)
[![Stars](https://img.shields.io/github/stars/YuLing-YL/Long-tigravity?style=flat-square&color=fb923c)](https://github.com/YuLing-YL/Long-tigravity/stargazers)
[![License](https://img.shields.io/badge/License-MIT-d97706?style=flat-square)](LICENSE)

**简体中文** · [English](README.en.md)

<br />

<img src="docs/assets/hero-demo.gif" width="460" alt="Long-tigravity 桌面小宠与四圆环额度演示" />

<br />

[🚀 快速安装](#-快速安装) · [🎭 动作图鉴](#-动作图鉴与互动彩蛋) · [📊 额度监控](#-四圆环额度监控) · [🔒 隐私安全](#-隐私与安全) · [📚 文档](#-文档导航)

</div>

---

## ✨ 核心亮点

| <div align="center">🐾 原生全透明桌宠</div> | <div align="center">⌨️ 跟着你一起打工</div> | <div align="center">📊 四圆环额度监控</div> |
| :--- | :--- | :--- |
| 零按钮视野、无 Dock / 任务栏占位，仅在 Antigravity 处于前台时自动悬浮（支持右键切换常驻置顶）。 | 感知任务运行状态，自动穿西装坐到电脑前敲键盘；多任务并发时打字更快，结束后脱回休闲装。 | `20px` 极简四圆环实时监测，`≤15%` 泛红闪烁提醒，配合 `/check-quota` 查看消耗折线与耗尽预测。 |

---

## 🚀 快速安装

> [!TIP]
> 不需要自己敲命令！复制下面这句话发给 **Google Antigravity** 对话框，它会自动识别 macOS / Windows 并完成安装：

```text
请帮我从 https://github.com/YuLing-YL/Long-tigravity 安装并启用 Long-tigravity 插件，按当前系统运行对应的安装脚本（macOS 用 install.sh，Windows 用 install.ps1），完成后提醒我重启 Antigravity。
```

**三步快速上手：**
**① 发送上方提示词完成安装** → **② 重启一次 Antigravity** → **③ 发送 `/quota-hud` 唤醒桌宠**（或发送 `/check-quota` 打开侧边栏趋势面板）

<details>
<summary>🛠️ 手动命令行安装（macOS / Windows）</summary>

如果已经在本地克隆本仓库，可以直接在仓库根目录执行：

**macOS：**
```bash
chmod +x install.sh && ./install.sh
```

**Windows (PowerShell)：**
```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

安装完成后重启一次 Antigravity，发送 `/quota-hud` 即可启动悬浮窗。详细环境依赖、严格校验（`agy plugin validate --strict`）与常见问题请查看 [安装指南](docs/installation.md)。

</details>

---

## 🎭 动作图鉴与互动彩蛋

<table>
  <tr>
    <td align="center" width="25%"><img src="src/hud/pet/idle_laugh_3.png" width="110" alt="捧腹大笑" /><br /><b>捧腹大笑</b></td>
    <td align="center" width="25%"><img src="src/hud/pet/idle_dance_3.png" width="110" alt="奶蛙摇独舞" /><br /><b>奶蛙摇独舞</b></td>
    <td align="center" width="25%"><img src="src/hud/pet/work_type_1.png" width="110" alt="穿西装打工" /><br /><b>穿西装打工</b></td>
    <td align="center" width="25%"><img src="src/hud/pet/work_redhead.png" width="110" alt="打工红温" /><br /><b>打工红温 💢</b></td>
  </tr>
  <tr>
    <td align="center" width="25%"><img src="src/hud/pet/idle_drag.png" width="110" alt="拎起晃动" /><br /><b>拎起晃动</b></td>
    <td align="center" width="25%"><img src="src/hud/pet/idle_zen.png" width="110" alt="盘腿打坐" /><br /><b>盘腿打坐</b></td>
    <td align="center" width="25%"><img src="src/hud/pet/idle_arms.png" width="110" alt="抱臂待机" /><br /><b>抱臂待机</b></td>
    <td align="center" width="25%"><img src="src/hud/pet/idle_kungfu.png" width="110" alt="马步出掌" /><br /><b>马步出掌</b></td>
  </tr>
  <tr>
    <td align="center" width="25%"><img src="src/hud/pet/idle_weak_1.png" width="110" alt="虚弱待机" /><br /><b>虚弱待机 😮‍💨</b></td>
    <td align="center" width="25%"><img src="src/hud/pet/work_weak_1.png" width="110" alt="虚弱打工" /><br /><b>虚弱打工 💦</b></td>
    <td align="center" width="25%"><img src="src/hud/pet/idle_weak_drag.png" width="110" alt="虚弱拎起" /><br /><b>虚弱拎起</b></td>
    <td align="center" width="25%"><img src="src/hud/pet/suit_weak_drag.png" width="110" alt="西装虚弱拎起" /><br /><b>西装虚弱拎起</b></td>
  </tr>
  <tr>
    <td align="center" colspan="4"><img src="src/hud/pet/suit_dead.png" width="120" alt="额度清零倒地" /><br /><b>额度清零倒地 💀</b></td>
  </tr>
</table>

| 操作 | 小宠反应 |
| :--- | :--- |
| **空闲单击** | 50% 随机锁定「捧腹大笑（5 帧）」或「奶蛙摇独舞（6 帧）」，播完前连点不会被打断 |
| **4.5 秒内连点 ≥ 4 次** | 触发「红温生气」：红头 + 冒白烟 + `💢` |
| **左键按住拖拽** | 切换提溜悬空动作，随鼠标速度产生 60fps 阻尼钟摆晃动，松手 Q 弹落地 |
| **25~30 秒无操作** | 随机瞬间切换待机彩蛋：「盘腿打坐 / 抱臂 / 马步出掌」 |
| **工作中戳它** | 打字速度翻倍 + 水平不耐烦微抖，继续连点触发「打工红温」 |
| **Gemini 额度 ≤ 阈值（默认 15%）** | 切换「虚弱状态」：脑袋发白、微喘摆动、吐白气；工作时疲惫慢速打字，被拖拽移动时也会切换虚弱拎起造型（分穿西装/不穿西装），阈值可在右键菜单切 `10% / 15% / 20%` |
| **Gemini 额度清零（0%）** | 播放专属倒下动画（眩晕腿软 → 向后仰倒 → 穿西装倒地），落地隐藏下方 4 圆环并在上方逐秒显示重置倒计时（周额度清零优先显示周重置，否则显示 5h 重置）；额度恢复时播放「撑地爬起 → 站稳脱西装复活」动画并恢复 4 圆环；点击尸体微颤飘 `💀`，拖拽拎起复用西装虚弱造型；若改用 Claude 跑任务则撑地爬起切回虚弱工作并恢复 4 圆环，任务结束再次倒地 |
| **2 个及以上任务并行** | 进入「努力打工」状态：极速狂敲键盘（2 任务 `~78ms`，3+ 任务 `~58ms`），身体高频前倾律动并叠加能量光晕、头侧飞汗 `💦`、键盘火花 `⚡✨` 与速度线 |
| **右键 / `Control + 左键`** | 一级菜单精简为 4 项（手动刷新额度、`设置 ▸`、复制诊断信息、关闭悬浮窗）；所有偏好统一收进 `设置 ▸` 子菜单：形象切换（**黄色奶龙（默认） / Gemini 彩色奶龙**）、显示模式、悬浮窗大小、始终置顶、暂停动画（省电）、预警开关与阈值、语言切换及 `试看动画 ▸`（含努力打工） |

---

## 📊 四圆环额度监控

![G 5h](https://img.shields.io/badge/G%205h-亮天蓝-38bdf8?style=flat-square)
![G 周](https://img.shields.io/badge/G%20周-钴蓝-2563eb?style=flat-square)
![C 5h](https://img.shields.io/badge/C%205h-亮橘橙-fb923c?style=flat-square)
![C 周](https://img.shields.io/badge/C%20周-深琥珀橙-d97706?style=flat-square)

- **智能自适应与后台刷新**：任务运行中每 **30 秒**刷新、任务结束**立即**刷新一次、空闲每 **5 分钟**刷新；窗口隐藏时降频为每 **15 分钟**后台刷新（省电暂停时停止），并与 MCP 服务共享 `last-snapshot.json` 缓存减少重复查询。
- **零遮挡悬停详情 & 菜单栏/托盘精简模式**：鼠标划过圆环即可查看精确百分比、重置倒计时与 **AI Credits 余额**；支持在「桌宠悬浮 / 桌宠 + 菜单栏 / 仅菜单栏精简」三种模式间切换（macOS 顶栏显示如 `G78% C22%`，Windows 托盘悬停显示余量）。
- **统一阈值、快消耗预警 & 复活提醒**：单一阈值（`10% / 15% / 20%`）通过 `hud-state.json` 在悬浮窗、侧边栏面板和 MCP 服务端实时同步；除了低额度预警外，还支持**按消耗速度提前预警**（预计重置前耗尽且 ETA ≤ 30 分钟时每周期提前提醒一次）与重置恢复提醒。
- **侧边栏 & Agent 轻量工具**：`/check-quota` 面板支持 **24h / 7d** 趋势切换、**近 7 天会话消耗估算排行（Top 5）**、**自定义 4 圆环映射**（自动补位新分组）、**中英文切换**及 **JSON / CSV** 导出；同时提供无界面的 `get_quota_status` 工具供 Agent 在大任务前评估余量与切换模型建议。
- **重启自动恢复**：关闭 Antigravity 时若悬浮窗处于打开状态，下次启动 MCP 服务时自动恢复。

---

## 🔒 隐私与安全

> [!NOTE]
> **100% 本地运行**：基于官方 Google Antigravity Plugin / MCP App / Lifecycle Hooks 规范构建，所有数据均直接取自本地官方 `agy usage --json` 与 `ConversationService`。无任何第三方服务器上传、无遥测采集、无任何鉴权绕过行为。

---

<details>
<summary>⚙️ 技术实现细节（双平台原生架构与 Hook 机制）</summary>

- **macOS 原生悬浮窗**：使用 Swift `NSPanel + WKWebView` 构建，无 Dock 图标占位，全透明无边框，仅在 Antigravity 前台激活时显示。
- **Windows 原生悬浮窗**：使用 .NET 8 WPF `WebView2CompositionControl` 结合 DirectComposition 实现逐像素透明合成，无任务栏图标。
- **非阻塞任务感知**：通过 `PreInvocation` / `Stop` Hook 同步会话状态与服务端地址，并结合本地 `ConversationService` 查询实现多任务并发加速（`≥ 2` 个任务同时运行时打字更快）。

</details>

<details>
<summary>📁 项目目录结构</summary>

```text
.
├── README.md                    # 中文主文档
├── README.en.md                 # English README
├── install.sh                   # macOS 一键构建、测试与软链安装脚本
├── install.ps1                  # Windows 一键构建 / 下载预编译 HUD 与挂载脚本
├── .github/workflows/           # macOS + Windows CI 与 Release 自动化发布
├── docs/
│   ├── assets/hero-demo.gif     # README 首屏演示动图
│   ├── architecture.md          # 架构、刷新调度与安全 Hook 机制
│   ├── customization.md         # 修改动作、配色、WebP 打包与二创指南
│   └── installation.md          # 双平台详细安装、升级与常见问题排查
├── src/
│   ├── server.mjs               # 跨平台 MCP 服务、状态持久化与悬浮窗生命周期
│   ├── activity-hook.mjs        # 非阻塞 PreInvocation / Stop 状态采集
│   ├── quota-provider.mjs       # agy usage --json 解析、缓存与冷却保护
│   ├── history-store.mjs        # 本地采样历史与消耗速率 / 耗尽时间估算
│   ├── ui/                      # 侧边栏 & 内联 MCP App 界面（含趋势折线）
│   └── hud/
│       ├── hud.html / hud.css   # 跨平台共享透明前端、状态机与 WebP 动画
│       ├── mac/                 # macOS Swift (NSPanel + WKWebView) 原生宿主
│       ├── win/                 # Windows .NET 8 WPF + WebView2 原生宿主
│       ├── pet/                 # 39 张透明背景动作/表情/倒地贴图
│       └── pet-raw/             # 原始参考图与视频序列帧
├── scripts/
│   ├── build.mjs                # esbuild / swiftc / dotnet / WebP 统一构建入口
│   └── sprites/                 # 离线 Swift 抠图与过渡帧提取脚本
├── test/                        # 自动化单元与 MCP 冒烟测试
└── long-tigravity/              # 标准 Antigravity 插件分发目录（plugin.json/hooks/skills）
```

</details>

---

## 📚 文档导航

- [English README](README.en.md)
- [安装与常见问题排查](docs/installation.md)
- [自定义动作、配色与换肤二创](docs/customization.md)
- [架构设计与安全 Hook 机制](docs/architecture.md)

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

## 📜 开源协议

本项目基于 [MIT License](LICENSE) 开源。
