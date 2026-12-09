# 安装与使用指南

## 1. 环境要求

- **操作系统**：macOS 14+（使用 Cocoa、`WKWebView` 与 Apple Vision 本地抠图能力）
- **运行时**：Node.js 20+、`npm`
- **编译工具**：Xcode Command Line Tools（提供 `swiftc`）
- **Antigravity CLI**：本机已登录的 `agy`（运行 `agy usage` 可正常返回额度数据）
- **可选优化**：`ffmpeg`（含 `libwebp` 时会自动将桌宠贴图压缩为 WebP，使 `hud.html` 体积减少约 70%）

## 2. 安装方式

### 方式 A：发给 Antigravity 一句话自动安装（推荐）

复制以下内容粘贴给 Antigravity：

```text
请帮我从 <你的 GitHub 仓库地址> 安装并启用 Long-tigravity 插件：克隆后运行 ./install.sh 构建并挂载插件，执行 agy plugin validate --strict 校验，然后帮我打开桌面悬浮窗。
```

### 方式 B：终端一键脚本安装

```bash
git clone <你的 GitHub 仓库地址>
cd antigravity-long-tigravity
chmod +x install.sh && ./install.sh
```

`install.sh` 会自动完成：
1. `npm install` 安装构建依赖（`esbuild`、`@modelcontextprotocol/sdk` 等）
2. `npm run build` 生成 `long-tigravity/dist/`（MCP 服务、Hook 脚本、侧边栏 UI、WebP 悬浮窗 HTML 与原生二进制 `quota-hud`）
3. `npm test` 运行全套单元与冒烟测试
4. 创建软链接 `~/.gemini/config/plugins/long-tigravity -> <repo>/long-tigravity` 并执行严格模式校验

## 3. 常用操作说明

| 操作 | 触发方式 |
| :--- | :--- |
| 打开/关闭桌面悬浮窗 | 在 Antigravity 输入 `/quota-hud` |
| 打开侧边栏额度趋势面板 | 在 Antigravity 输入 `/check-quota` |
| 缩放/置顶/暂停/手动刷新 | 在悬浮窗任意位置 **右键** 或 **Control + 左键** |
| 触发大笑 / 奶蛙摇 / 红温 | 空闲时左键点击小宠；4.5 秒内连续点 ≥4 次红温生气 |
| 拎起小宠甩动 | 在悬浮窗任意位置按住左键拖拽 |

## 4. 常见问题

### 为什么提示“未检测到 `agy` CLI”或“请登录 agy”？
请确认终端可以执行 `agy usage`，如提示未安装请在 Antigravity IDE 中安装 CLI 工具链；如未登录请按提示完成 OAuth 登录（若当前使用纯 Gemini API Key 模式，`agy usage` 本身不支持额度接口）。

### 为什么没有系统通知弹窗？
首次运行 `osascript` 发送通知时，macOS 可能询问是否允许通知，请在“系统设置 -> 通知 -> 脚本编辑器 / Antigravity”中允许横幅提醒，并在悬浮窗右键菜单确认勾选「低额度系统提醒 (≤15%)」。
