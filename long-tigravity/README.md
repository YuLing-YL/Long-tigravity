# Long-tigravity (Plugin Bundle)

这是 **Long-tigravity**（macOS & Windows）插件的可运行分发目录，配合仓库根目录源码构建生成：

- **双平台桌面小宠悬浮窗**：macOS（Swift `NSPanel + WKWebView`）与 Windows（WPF `WebView2CompositionControl`）共用同一套透明前端与 WebP 动画，包含 `20px` 四圆环（`G 5h / G 周 / C 5h / C 周`）、悬停百分比与本地倒计时。
- **右键控制菜单**：画面零按钮，在悬浮窗右键可刷新额度、调整缩放（小/中/大）、切换置顶、暂停动画、开关低额度系统通知，或试看工作动画 / 虚弱状态 / 死亡状态。
- **自动状态切换**：通过非阻塞 `PreInvocation` / `Stop` Hook 同步会话状态与最新服务地址，Antigravity 运行任务时自动切换穿西装打字（多任务并发加速）、任务结束脱回休闲装并立即刷新一次额度；Gemini `<15%` 进入虚弱态，`0%` 播放倒下动画隐藏四圆环并显示上方逐秒重置倒计时。
- **侧边栏额度面板**：展示卡片、历史消耗折线与预计耗尽时间。

详细文档与源码修改指南请查看仓库根目录的 `README.md` 与 `docs/`。
