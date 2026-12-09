# Long-tigravity

[English README](README.en.md) · [安装指南](docs/installation.md) · [自定义与换肤](docs/customization.md) · [架构设计](docs/architecture.md)

**Long-tigravity** 是一个专为 **Google Antigravity（macOS & Windows）** 打造的开源桌面宠物与模型额度监控插件：一个会穿西装帮你敲代码、能被提溜晃动、会在桌面上捧腹大笑和跳「奶蛙摇」的透明 3D 桌面小宠，配合极简四圆环实时监测额度与消耗趋势。

---

## 一句话安装（复制发给 Antigravity 自动安装）

不需要自己敲命令，直接把下面这句话发给你的 **Google Antigravity** 对话框即可根据当前系统（macOS 或 Windows）自动克隆、构建并完成安装：

```
请帮我从 https://github.com/YuLing-YL/Long-tigravity 安装并启用 **Long-tigravity** Antigravity 插件：克隆仓库后，macOS 运行 `chmod +x install.sh && ./install.sh`、Windows 运行 `powershell -ExecutionPolicy Bypass -File .\install.ps1` 完成构建与挂载；如有 `agy` 则运行 `agy plugin validate --strict` 校验，完成后告诉我重启 Antigravity 即可用 `/quota-hud` 启动悬浮窗。
```


如果已经在本地克隆本仓库，也可以直接执行：

**macOS:**
```bash
chmod +x install.sh && ./install.sh
```

**Windows (PowerShell):**
```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

安装完成后重启一次 Antigravity，再在对话框中发送 `/quota-hud` 即可唤醒桌面小宠。

---

## 核心特性

- **双平台原生全透明桌面小宠（零按钮视野）**：macOS 采用原生 Swift `NSPanel + WKWebView`（无 Dock 图标），Windows 采用原生 .NET 8 WPF `WebView2CompositionControl`（DirectComposition 透明合成、无任务栏图标），仅在 Antigravity 处于前台时自动悬浮，切走自动隐藏。
- **动态工作状态与并发加速**：通过非阻塞 `PreInvocation` / `Stop` Hook 同步会话状态与服务端地址并结合本地 `ConversationService` 查询——Antigravity 运行任务时自动穿西装坐到电脑前敲键盘（多任务并发 ≥2 个时打字更快），任务结束后脱回休闲装。
- **丰富的物理与交互动作**：
  - **空闲单击**：50% 随机锁定「捧腹大笑（5 帧 3D 连贯动作）」或「奶蛙摇独舞（6 帧搓手摇摆）」，播完前连点不互切，4.5 秒内连续点 ≥4 次触发「红温生气（红头 + 冒白烟 + `💢`）」。
  - **长久待机彩蛋**：连续 25~30 秒无操作时随机瞬间切换「盘腿打坐 / 抱臂 / 马步出掌」。
  - **物理拎起甩动**：在悬浮窗任意位置按住左键拖拽，小宠会变成被提溜悬空的动作并随鼠标速度产生阻尼钟摆晃动，松手 Q 弹落地。
  - **工作中戳它**：打字速度翻倍 + 水平不耐烦微抖，连点触发「打工红温」。
- **极简 20px 四圆环 & 智能刷新**：
  - 固定展示 `[G 5h · 亮天蓝]`、`[G 周 · 钴蓝]`、`[C 5h · 亮橘橙]`、`[C 周 · 深琥珀橙]`，低于 `15%` 自动泛红闪烁并支持系统通知提醒。
  - **任务运行中每 30 秒刷新、任务结束立即刷新一次、空闲每 5 分钟刷新**；鼠标划过圆环即可查看具体百分比，且重置倒计时每 30 秒在本地自动走字。
- **右键原生菜单（Control + 左键通用）**：
  - 手动刷新额度
  - 悬浮窗大小：`小 (80%)` / `中 (100%)` / `大 (125%)`
  - 始终置顶（跨应用常驻）
  - 暂停动画（省电模式）
  - 低额度系统提醒开关（`≤15%`）
  - 试看工作动画 / 关闭悬浮窗
- **侧边栏面板 & 消耗趋势预测**：通过 `/check-quota` 打开侧边栏或对话内联卡片，自动记录采样历史并绘制 SVG 消耗折线与「预计多久耗尽」估算。
- **重启自动恢复**：若关闭 Antigravity 时悬浮窗处于打开状态，下次启动 MCP 服务时自动恢复悬浮窗。

---

## 目录结构

```text
.
├── README.md                    # 中文主文档
├── README.en.md                 # English README
├── install.sh                   # macOS 一键构建、测试与软链安装脚本
├── install.ps1                  # Windows 一键构建 / 下载预编译 HUD 与挂载脚本
├── .github/workflows/           # macOS + Windows CI 与 Release 自动化发布
├── docs/
│   ├── architecture.md          # 架构、刷新调度与安全 Hook 机制
│   ├── customization.md         # 修改动作、配色、WebP 打包与二创指南
│   └── installation.md          # 双平台详细安装、升级与常见问题排查
├── src/
│   ├── server.mjs               # 跨平台 MCP 服务、状态持久化与悬浮窗生命周期
│   ├── activity-hook.mjs        # 非阻塞 PreInvocation / Stop 状态采集
│   ├── quota-provider.mjs       # agy usage --json 解析、缓存与冷却保护
│   ├── history-store.mjs        # 本地采样历史与消耗速率 / 耗尽时间估算
│   ├── ui/                      # 侧边栏 & 内联 MCP App 界面（含趋势折线）
│   └── hud/                     # macOS Swift + Windows WPF/WebView2 悬浮窗、Web 前端与贴图素材
├── scripts/                     # esbuild / swiftc / dotnet / WebP 打包脚本与抠图工具
├── test/                        # 自动化单元与 MCP 冒烟测试
└── long-tigravity/              # 标准 Antigravity 插件分发目录（plugin.json/hooks/skills）
```

---

## 致谢与许可

- 基于官方 Google Antigravity Plugin / MCP App / Lifecycle Hooks 规范构建，使用本地官方 `agy usage --json` 与 `ConversationService`，无任何第三方服务器上传或绕过行为。
- 开源协议：[MIT License](LICENSE)。
