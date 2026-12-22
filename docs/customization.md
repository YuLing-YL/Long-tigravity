# 自定义动画、配色与素材管线

## 1. 调整圆环配色与悬浮窗尺寸

编辑 [src/hud/hud.css](../src/hud/hud.css) 顶部的 `:root` 变量即可实时定制基础宽高、圆环大小与 4 个分组色系：

- `--hud-ring-g5h`: Gemini 5 小时窗口色（默认 `#38bdf8`）
- `--hud-ring-gw`: Gemini 周限额色（默认 `#2563eb`）
- `--hud-ring-c5h`: Partner / Claude / GPT 5 小时窗口色（默认 `#fb923c`）
- `--hud-ring-cw`: Partner / Claude / GPT 周限额色（默认 `#d97706`）
- `--hud-ring-alert`: 低额度警示闪烁色（默认 `#ef4444`）

运行时也可以直接在悬浮窗右键菜单选择 **小 (80%) / 中 (100%) / 大 (125%)**，无需重新编译。

## 2. 修改小宠点击动作与待机彩蛋

编辑 [src/hud/hud.html](../src/hud/hud.html) 中的：

- `window.QUOTA_PET_INTERACTIONS`（`onIdleClick` / `onWorkingClick`）
- `PetAnimator` 中的 `LAUGH_SEQ`、`DANCE_SEQ`、`PASSIVE_POSES`（`kungfu` / `zen` / `arms`）

## 3. 替换或重生成透明素材

仓库原图整理在本地 `src/hud/pet-raw/` 下（v1.2.0 起已移出 git 追踪并加入 `.gitignore` 以减小仓库体积），所有脚本均使用仓库内相对路径，可离线可重复生成：

- `scripts/sprites/cutout-sprites.swift`：基于 Apple Vision 对基础站立/西装/打字原图抠图，并从三视图切出侧身过渡图
- `scripts/sprites/fix-typing-hands.swift`：修补打字第二帧的远侧手落键贴合
- `scripts/sprites/make-expression-sprites.swift`：生成红温生气与工作不耐烦/打工红温表情
- `scripts/sprites/extract-video-and-kungfu-sprites.swift`：提取「捧腹大笑」5 帧序列与「马步出掌」
- `scripts/sprites/extract-dance-and-poses.swift`：提取「奶蛙摇」6 帧序列与「盘腿打坐 / 抱臂」
- `scripts/sprites/make-drag-sprites.swift`：抠出休闲与西装两种「被拎起来」悬空图
- `scripts/sprites/cutout-weak-sprites.swift`：生成 `<15%` 虚弱待机/打工/拖拽、以及 `0%` 倒地死亡与倒下/爬起过渡关键帧（含半透明灵魂提取与西装内衬修补）
- `scripts/sprites/make-gemini-skin.swift`：基于 `src/hud/pet/*.png` 全部 39 帧生成「Gemini 彩色奶龙」极光流彩渐变形象至 `src/hud/pet-gemini/`（精准着色暖黄皮肤并保留 3D 光影、肚皮、绿眼、西装、领带与木桌）

修改 `src/` 或 `src/hud/pet/` 后运行以下命令重新打包并重启悬浮窗即可生效：

```bash
npm run build && npm test
```
