# Tasks: initial-web-loader

## 1. 基础加载

- [x] 创建最小 Web 页面结构：`index.html` + 独立 JS。
- [x] 支持加载 `*.decompressed.json`。
- [x] 支持加载 `*.decompressed.resx.json`。
- [x] 支持加载 atlas PNG。
- [x] 解析 `metadata.base`、`metadata.charaProfile`。
- [x] 解析 `source.tex.icon` 为 atlas region map。
- [x] 解析 `object` 中默认 chara/motion 的 layer tree。
- [x] 实现 frameList 的基础采样。
- [x] 实现 Canvas 2D 基础绘制。
- [x] 显示默认角色静态画面。
- [x] 在 UI 中展示资源加载状态、缺失资源和 drawable 数量。

## 2. Motion 切换

- [x] 从 `metadata.timelineControl` 列出 motion。
- [x] 区分主 motion 与 diff motion。
- [x] 点击 motion 后切换当前 motion。
- [x] 应用 `loopBegin`、`loopEnd`、`lastTime`。
- [x] 支持 `seek` 到指定时间/帧。
- [x] 验证 `待機` 与 `おさんぽ` 至少能切换并产生可见变化（timeline 变量 → layer 时间 + mesh 变形）。

## 3. Motion 播放

- [x] 实现 requestAnimationFrame 渲染循环。
- [x] 实现播放/暂停。
- [x] 实现循环播放。
- [x] 实现速度倍率预留。
- [x] 在 UI 显示当前时间/帧。
- [x] 避免每帧重复全量解析 JSON，缓存 layer 与 atlas 结构。
- [x] Timeline 播放驱动 runtime variables；Object Motion 播放驱动 layer 时间。

## 4. 表情切换

- [x] 从 `metadata.instantVariableList` 提取 face 相关变量。
- [x] 从 diff timeline 与 face motion 提取离散表情选项。
- [x] 提供表情切换控件。
- [x] 优先支持 `face_eye_open`、`face_mouth`、`face_cheek`（通过 diff timeline / 变量 overlay）。
- [x] 验证 `通常`、`怒`、`笑` 等候选能映射到可见变化（diff timeline 叠加变量）。
- [x] 对暂未支持的变量在 UI 中做调试提示。

## 5. 对齐 FreeMote 行为

- [x] 对照 `StaticMotionPainterCore` 检查资源遍历逻辑。
- [x] 对照 FreeMote Viewer 检查 motion 列表与播放行为。
- [x] 实现 timeline 变量 → parameterize layer 时间映射（含 division 推断）。
- [x] 启用 mesh 变形绘制与 layer deform 传播。
- [x] 记录一期暂不支持项：mask、物理、smoothing、native diff timeline 并发播放。
- [x] 更新 README，说明一期输入格式和启动方式。

## 6. 验收

- [ ] 使用 `/Users/illusion/Downloads/psb` 样本完成手动验收。
- [ ] 记录加载截图或调试输出。
- [ ] 确认无浏览器控制台阻断性错误。
- [ ] 确认样本 PNG 路径、JSON 路径在 README 中有说明。
