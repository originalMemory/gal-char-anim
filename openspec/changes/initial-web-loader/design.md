# Design: Web Loader for Decompiled PSB Data

## Decision

一期不在 Web 端解析原始 `.psb`。Web 端输入采用 FreeMote 已转换的数据：

- `*.decompressed.json`：motion、object、source、metadata 等主数据。
- `*.decompressed.resx.json`：资源索引。
- PNG atlas：例如 `stchit01vll.decompressed/tex-texture.png`。

这样可以先验证“浏览器动态加载与渲染”的闭环，后续再决定是否移植 PSB 二进制解析。

## Runtime Modules

### `loader.js`

负责读取文件并构造运行时数据：

- `loadCharacter({ motionJson, resxJson, assetsBaseUrl })`
- 解析 `metadata.base` 获取默认 chara/motion。
- 解析 `metadata.timelineControl` 获取 motion 控制项。
- 解析 `object` 获取角色 motion 层级。
- 解析 `source` 获取 atlas region 与 origin。
- 解析 `resx.Resources` 获取贴图路径。

### `renderer.js`

负责 Canvas 2D 绘制：

- 初始化 canvas 和 viewport。
- 加载 atlas 图片。
- 将 drawable resources 按 z 排序。
- 用 `drawImage` 按 atlas region 裁剪绘制。
- 应用坐标、origin、opacity、flip、scale、rotation。

### `motion.js`

负责 motion/timeline 采样：

- `listMotions(character)`
- `setMotion(label)`
- `play()`
- `pause()`
- `seek(frameOrTime)`
- 对 `metadata.timelineControl[].variableList[].frameList` 做基础采样。

### `expression.js`

负责表情参数：

- 从 `metadata.instantVariableList` 和 face 相关 label 中提取可切换项。
- 优先支持 `face_eye_open`、`face_eyebrow`、`face_eye_sp`、`face_hitomi_sp`、`face_mouth_sp`、`face_mouth`、`face_cheek`、`face_tears`、`face_eye_hi`。
- 初期可以只暴露离散选项，后续扩展为参数滑杆。

## Render Algorithm

一期参考 `StaticMotionPainterCore` 的流程：

1. 找到当前 chara 和 motion 的 layer collection：`object[chara].motion[motion].layer`。
2. 深度遍历 `children` 和 `layer`。
3. 每个 layer 读取 `frameList`，按当前时间选择最后一个 `time <= currentTime` 的 frame。
4. frame type 为 null 时跳过；single frame 仅在时间匹配时显示；continuous/tween frame 持续显示。
5. 读取 frame content：
   - `src`
   - `icon`
   - `coord`
   - `opa`
   - `fx` / `fy`
   - `angle`
   - `zx` / `zy`
   - `sx` / `sy`
   - `ox` / `oy`
6. 合成父子 transform。
7. 解析资源：
   - `src` 指向 `source` 时，用 `source[src].icon[icon]` 找 atlas region。
   - `src` 指向 `object` 时，递归进入对应 motion。
   - `src` 形如 `motion/{chara}/{motion}` 时，递归进入嵌套 motion。
8. 得到 drawable resource 后按 z 排序。
9. 绘制到 Canvas。

## Coordinate Model

内部采用角色世界坐标，Canvas 居中显示：

- 默认中心优先参考 `metadata.charaProfile.pixelMarker.bounds*`。
- 如果 bounds 不可用，则根据 drawable resources 的 bounds 自动居中。
- 一期提供基本缩放以保证角色完整显示。

## Motion Handling

FreeMote Viewer 中 motion 分为 main timeline 和 diff timeline；Web 一期先按 `metadata.timelineControl` 展示：

- `diff: 0` 作为主 motion。
- `diff: 1` 或其他非 0 值作为差分/表情候选。
- `loopBegin` / `loopEnd` 控制循环播放。
- `lastTime` 为结束时间；若为 `-1`，使用 `loopEnd` 或最大关键帧时间。

变量 timeline 的输出先进入 runtime variable map，再由渲染阶段决定是否应用到 layer/motion 采样。若某些变量暂时无法影响画面，UI 仍可展示但标记为未完全支持。

## UI Shape

一期页面可以保持简单：

- 左侧或顶部：文件/目录说明、加载按钮。
- 中间：Canvas。
- 右侧：motion 列表、播放/暂停、时间轴、表情控件。
- 调试区：当前 motion、frame/time、缺失资源、渲染 drawable 数量。

HTML 和 JS 拆开，便于后续迁移到 Vite/TypeScript。

## Validation

以 `/Users/illusion/Downloads/psb/stchit01vll.decompressed.json` 为验收样本：

- 能读取默认 `all_parts` / `タイムライン構造`。
- 能找到 `待機`、`おさんぽ` 等 timeline。
- 能使用 `stchit01vll.decompressed/tex-texture.png` 作为 atlas。
- 能基于 `source.tex.icon` 裁剪并显示图层。
