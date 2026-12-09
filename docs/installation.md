# 安装与使用指南（macOS & Windows）

## 1. 环境要求

### 通用依赖
- **运行时**：Node.js 20+、`npm`
- **Antigravity CLI**：本机已登录的 `agy`（运行 `agy usage` 可正常返回额度数据）
- **可选优化**：`ffmpeg`（含 `libwebp` 时会自动将桌宠贴图压缩为 WebP，使 `hud.html` 体积减少约 70%；无 `ffmpeg` 会自动回退为 PNG）

### macOS
- **系统**：macOS 14+（使用 Cocoa、`WKWebView` 与 Apple Vision 本地抠图能力）
- **编译工具**：Xcode Command Line Tools（提供 `swiftc`）

### Windows
- **系统**：Windows 10 / 11（自带 Edge WebView2 运行时）
- **悬浮窗编译 / 预编译（二选一）**：
  - 安装 `.NET 8+ SDK`（`winget install Microsoft.DotNet.SDK.8`），本机直接源码编译 `quota-hud.exe`
  - 或不装 SDK，直接运行 `powershell -ExecutionPolicy Bypass -File .\install.ps1` 自动从 GitHub Release 下载预编译自包含单文件 `quota-hud-win-{x64,arm64}.exe`（若尚未发布 Release，也会先完成侧边栏版安装）

## 2. 安装方式

### 方式 A：发给 Antigravity 一句话自动安装（推荐）

复制以下内容粘贴给 Antigravity：

```text
请帮我从 https://github.com/YuLing-YL/Long-tigravity 安装并启用 Long-tigravity 插件：克隆仓库后，macOS 运行 chmod +x install.sh && ./install.sh、Windows 运行 powershell -ExecutionPolicy Bypass -File .\install.ps1 构建并挂载插件，如有 agy 则执行 agy plugin validate --strict 校验，完成后告诉我重启 Antigravity 再用 /quota-hud 启动悬浮窗。
```

### 方式 B：macOS 终端一键安装

```bash
git clone https://github.com/YuLing-YL/Long-tigravity.git
cd Long-tigravity
chmod +x install.sh && ./install.sh
```

`install.sh` 会自动完成：
1. `npm install` 安装构建依赖
2. `npm run build` 生成 `long-tigravity/dist/`（MCP 服务、Hook 脚本、侧边栏 UI、WebP `hud.html` 与 macOS 原生 `quota-hud`）
3. `npm test` 运行测试套件
4. 创建软链接 `~/.gemini/config/plugins/long-tigravity -> <repo>/long-tigravity` 并执行严格模式校验

### 方式 C：Windows PowerShell 一键安装

```powershell
git clone https://github.com/YuLing-YL/Long-tigravity.git
cd Long-tigravity
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

> 安装完成后请重启一次 Antigravity 以加载新挂载的插件，随后即可输入 `/quota-hud` 或 `/check-quota`。

`install.ps1` 会自动完成智能回退流程：
1. `npm install` 安装依赖
2. 若本机检测到 `.NET 8+ SDK`，运行 `npm run build` 编译生成 `long-tigravity\dist\quota-hud.exe`
3. 若未安装 `.NET 8+ SDK`，先构建跨平台 JS/HTML 资产，再自动从 GitHub Release 下载匹配架构（`win-x64` / `win-arm64`）的自包含 `quota-hud.exe`；若下载不可用，也会保留完整的侧边栏额度面板并提示安装 SDK 命令
4. 优先免管理员权限创建 **NTFS Junction** 挂载 `%USERPROFILE%\.gemini\config\plugins\long-tigravity -> <repo>\long-tigravity`（如跨盘或非 NTFS 失败则自动回退为复制目录）

> **常用可选参数**：
> - `.\install.ps1 -Repo YuLing-YL/Long-tigravity`：手动指定下载 Release 的 GitHub 仓库
> - `.\install.ps1 -ForceCopy`：跳过 Junction，直接复制插件目录
> - `.\install.ps1 -SkipReleaseDownload`：离线或纯源码模式，跳过预编译二进制下载

## 3. 常用操作说明

| 操作 | 触发方式 |
| :--- | :--- |
| 打开/关闭桌面悬浮窗 | 在 Antigravity 输入 `/quota-hud` |
| 打开侧边栏额度趋势面板 | 在 Antigravity 输入 `/check-quota` |
| 缩放/置顶/暂停/手动刷新 | 在悬浮窗任意位置 **右键**（macOS 亦支持 `Control + 左键`） |
| 触发大笑 / 奶蛙摇 / 红温 | 空闲时左键点击小宠；4.5 秒内连续点 ≥4 次红温生气 |
| 拎起小宠甩动 | 在悬浮窗任意位置按住左键拖拽 |

## 4. 常见问题

### 为什么提示“未检测到 `agy` CLI”或“请登录 agy”？
请确认终端/PowerShell 可以执行 `agy usage`；如未在 `PATH` 中，可在 `mcp_config.json` 或系统环境变量配置 `AGY_BIN`（例如 Windows 下的 `agy.cmd` 或 `agy.exe` 路径）；如未登录请按提示完成 OAuth 登录（纯 Gemini API Key 模式不支持套餐额度接口）。

### Windows 上打开悬浮窗提示找不到 `quota-hud.exe`？
说明安装时既没有本机 `.NET 8 SDK`，也没有从 Release 下载到 `quota-hud.exe`。可运行：
```powershell
winget install Microsoft.DotNet.SDK.8
npm run build
```
完成后即可在 Antigravity 中输入 `/quota-hud` 启动悬浮窗。

### 为什么没有系统通知弹窗？
- **macOS**：首次通过 `osascript` 发送通知时，请在「系统设置 -> 通知 -> 脚本编辑器 / Antigravity」允许横幅提醒。
- **Windows**：悬浮窗使用托盘气球通知发送预警，请确认未开启系统专注助手/勿扰模式，并在悬浮窗右键菜单确认勾选「低额度系统提醒 (≤15%)」。
