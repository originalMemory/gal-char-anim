# Change: initial-web-loader

## Summary

一期实现“已解析 PSB 数据”的 Web 加载与基础控制。输入不直接处理二进制 `.psb`，而是加载 FreeMote 反编译后的 `*.decompressed.json`、`*.decompressed.resx.json` 以及 PNG 贴图资源，在浏览器中完成初步立绘展示。

## Motivation

项目当前目标是验证 Galgame 立绘 PSB 的 Web 运行时可行性。二进制 PSB 解密、反编译和贴图导出已经可以由 FreeMote 工具链完成；一期如果直接从原始 PSB 做解析，会把风险集中在格式兼容和浏览器端二进制解析上，不利于快速验证动态立绘渲染。

已有样本位于 `/Users/illusion/Downloads/psb`：

- `stchit01vll.decompressed.json`
- `stchit01vll.decompressed.resx.json`

样本结构显示：

- `metadata.timelineControl` 提供主 timeline/motion 列表和变量关键帧。
- `metadata.base` 指向默认角色与默认 motion：`all_parts` / `タイムライン構造`。
- `object.all_parts.motion` 存放角色 motion 层级。
- `source.tex.icon` 存放贴图 atlas 中每个 icon 的裁剪区域、origin 与 zorder。
- `resx.Resources` 将资源 id 映射到 PNG，例如 `stchit01vll.decompressed/tex-texture.png`。

## FreeMote Reference

FreeMote Viewer 直接通过 `Emote` / `EmotePlayer` 加载 PSB，并使用 D3D 渲染：

- `refs/FreeMote/FreeMote.Tools.Viewer/MainWindow.xaml.cs`
- `refs/FreeMote/FreeMote.Tools.Viewer/MainWindow.xaml`

对一期 Web 实现更直接的参考是 FreeMote 的静态 motion 绘制逻辑：

- `refs/FreeMote/FreeMote.Psb/StaticMotionPainterCore.cs`
- `refs/FreeMote/FreeMote.Psb/SprPainter.cs`

关键逻辑：

- 从 `object.{chara}.motion.{motion}.layer` 开始遍历。
- 对每个 layer 的 `frameList` 按当前时间取有效 frame。
- 从 frame content 读取 `src`、`icon`、`coord`、`opa`、`angle`、`zx`、`zy`、`sx`、`sy`、`fx`、`fy`、`ox`、`oy`。
- 将父子 transform 合成后生成 drawable resource。
- 按 z 值排序后绘制。
- 资源定位支持 `src/{part}/{icon}`、`motion/{chara}/{motion}`、`source` 引用和 `object` 嵌套 motion 引用。

## Scope

### In Scope

- 加载已解析 JSON 和 resx JSON。
- 加载 PNG atlas。
- 建立浏览器端角色模型数据结构。
- 在 Canvas 2D 上显示默认姿态。
- 提供简单 HTML 页面和独立 JS 文件。
- 列出 motion/timeline。
- 支持 motion 切换与播放/暂停。
- 支持初步表情切换，优先基于样本中的 face 相关变量/差分。

### Out of Scope

- 浏览器端直接解析或解密二进制 `.psb`。
- 完整复刻 FreeMote/EMT 原生运行时。
- WebGL 加速、mesh deformation、mask/stencil 的完整实现。
- 物理效果（胸揺れ、髪揺れ等）的一期完整模拟。
- 通用游戏资源提取器。

## Success Criteria

- 打开本地 Web 页面后，可以选择 `/Users/illusion/Downloads/psb` 中的样本数据并加载。
- 页面能显示默认立绘，不出现资源缺失导致的整体空白。
- 页面能列出可用 motion。
- 选择 motion 后，画面能按 timeline 关键帧更新。
- 可以播放/暂停当前 motion。
- 可以切换至少一组表情相关参数或差分，并反映到画面。

## Implementation Direction

一期采用静态资源加载 + Canvas 2D 渲染：

- HTML 负责页面结构、文件选择、控制按钮和 canvas。
- JS 负责 JSON 读取、资源加载、motion 采样、transform 合成和 canvas 绘制。
- 不引入复杂构建工具也可先跑通；后续再演进到 Vite + TypeScript。

## Risks

- FreeMote 的 `EmotePlayer` 原生运行时包含变量系统、差分 timeline、mask、mesh、物理与 smoothing；一期只实现子集，画面可能与 FreeMote Viewer 不完全一致。
- 样本 JSON 很大，直接在浏览器解析和遍历可能有性能压力，需要缓存 motion、layer 和 atlas region。
- 表情不一定都是独立 motion，可能是 timeline 变量、差分 timeline 或 face 相关参数组合，需要先按样本结构落一个可扩展抽象。
