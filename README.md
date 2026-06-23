# gal-char-anim

将 Galgame 立绘 **PSB**（EMT / M2 Packaged Struct Binary）解析并在浏览器中动态渲染，实现类似 **Live2D** 的分层、表情与动作控制。

## 背景

多数日式 AVG / Galgame 使用 EMT 引擎的 PSB 格式存储角色立绘。PSB 内包含：

- 分层贴图（身体、头发、眼睛、嘴、服装等）
- 骨骼 / 变形数据（Motion）
- 表情与动作切换逻辑

[FreeMote](https://github.com/UlyssesWu/FreeMote) 是目前最完整的 PSB 解析与工具链。本项目以其为**解析与渲染逻辑的参考**，在 Web 端重建一套轻量运行时，使立绘可在网页中交互展示。

> **格式确认**：PSB 文件头通常为 `PSB` / `PSZ` / `mdf`。若文件头不符，可能不是 EMT PSB（例如 Live2D 的 `.mtn`、PS3 的 PlayStation Binary 等），本工具链不适用。

## 目标

| 能力 | 说明 |
|------|------|
| PSB 解析 | 解密（如需要）、反编译为 JSON + 贴图资源 |
| 分层渲染 | 按 z-order 合成角色各部件 |
| 表情 / 动作 | 切换差分、播放 Motion，支持参数驱动（眨眼、口型等） |
| Web 交互 | 鼠标跟随、点击切换表情、API 供前端 / 脚本调用 |
| 预览工具 | 本地开发服务器 + 调试面板 |

## 一期需求

一期先加载 FreeMote 已解析出的 `*.decompressed.json`、`*.decompressed.resx.json` 和 PNG 贴图，不在浏览器中直接解析二进制 PSB。需求文档见 `openspec/changes/initial-web-loader/`。

## 本地预览

当前原型是静态 HTML + JS：

```bash
python3 -m http.server 5173
```

然后打开 `http://localhost:5173/`，选择 FreeMote 输出目录，例如 `/Users/illusion/Downloads/psb`。目录需要包含：

- `*.decompressed.json`
- `*.decompressed.resx.json`
- 与 JSON 同名的贴图目录，例如 `stchit01vll.decompressed/tex-texture.png`

浏览器不能从单个 JSON 文件自动读取旁边的图片，所以页面使用“目录选择”一次性授权读取 JSON、resx 和子目录贴图。

## E-mote WebGL SDK 验证（官方 WASM 运行时）

SDK 已 vendored 在 `vendor/emote-webgl/`（2018/02/05 M2 官方 WebGL SDK，含 `emotedriver.js` + ES5 版 `emoteplayer.js`）。

若自研 Canvas 路线无法完整还原 mesh 变形，可用该 SDK（与 FreeMote Viewer 同源 `EmotePlayer`）直接加载二进制 PSB。

**格式注意**：FreeMote 反编译再打包的 PSB 多为 **PSB v4 + win 平台**（JSON 里 `"spec": "win"`）。FreeMote Viewer 能打开，但 **2018 E-mote WebGL SDK** 的样本均为 **PSB v3 + ems**。需先转换：

```bash
PsBuild port -p ems stchit01vll.decompressed.psb
```

转换后的文件在 demo 页通过文件选择器加载。

1. 启动 HTTP 服务并打开 demo：

```bash
python -m http.server 5173
```

浏览器访问：`http://localhost:5173/apps/emote-viewer/`

默认加载 `待機` timeline。若 `.decompressed.psb` 无法加载，可尝试 FreeMote `EmtConvert` 转 pure PSB，或导出 `.emtbytes`。

> **许可**：E-mote WebGL SDK 与 FreeMote（CC BY-NC-SA）为不同许可，商用前请分别确认条款。

## 架构（规划）

```
┌─────────────┐     ┌──────────────────┐     ┌─────────────────┐
│  .psb 立绘   │ ──► │  解析 / 转换管线   │ ──► │  Web 运行时      │
│  (游戏资源)  │     │  (CLI / 构建步骤)  │     │  Canvas / WebGL  │
└─────────────┘     └──────────────────┘     └─────────────────┘
                            ▲
                            │ 参考实现
                    ┌───────┴────────┐
                    │  refs/FreeMote │
                    └────────────────┘
```

### 数据流

1. **输入**：游戏目录中的 `.psb` / `.pimg` / `.mmo` / `.mtn` 等 EMT 资源
2. **解析**（参考 FreeMote）：
   - `EmtConvert` — 加密 PSB 转纯 PSB
   - `PsbDecompile` — 反编译为 JSON + PNG/WebP 等资源
3. **转换**（本项目）：将 FreeMote 输出整理为 Web 友好的中间格式（角色描述、图层树、动作表、贴图 atlas）
4. **渲染**（本项目）：浏览器端读取中间格式，分层绘制并响应表情 / 动作指令

## 参考仓库：FreeMote

本地路径：`refs/FreeMote`（不纳入本仓库版本管理，需自行拉取）

```bash
git clone --depth 1 https://github.com/UlyssesWu/FreeMote.git refs/FreeMote
```

### 关键模块

| 模块 | 路径 | 用途 |
|------|------|------|
| FreeMote.Psb | `refs/FreeMote/FreeMote.Psb/` | PSB 二进制读写、类型定义 |
| FreeMote.PsBuild | `refs/FreeMote/FreeMote.PsBuild/` | 编译 / 反编译 PSB |
| FreeMote.Tools.PsbDecompile | `refs/FreeMote/FreeMote.Tools.PsbDecompile/` | 命令行反编译工具 |
| FreeMote.Tools.Viewer | `refs/FreeMote/FreeMote.Tools.Viewer/` | 桌面预览器（渲染逻辑参考） |
| FreeMote.Psb/SprPainter | `refs/FreeMote/FreeMote.Psb/SprPainter.cs` | 精灵绘制 |
| FreeMote.Psb/StaticMotionPainterCore | `refs/FreeMote/FreeMote.Psb/StaticMotionPainterCore.cs` | 静态动作绘制 |

### 常用命令（FreeMote 预编译工具）

详见 [FreeMote Wiki - 命令行用法](https://github.com/UlyssesWu/FreeMote/wiki/CommandLine-Usage-for-Tools)。

```bash
# 反编译 PSB → JSON + 资源
PsbDecompile.exe input.psb -o ./output

# 加密 PSB → 纯 PSB（若需要）
EmtConvert.exe input.psb -o output.psb
```

测试样本可从 [FreeMote.Samples](https://github.com/Dual-Vector-Foil/FreeMote.Samples) 获取。

### 构建 FreeMote（可选）

需要 **VS 2022** + **.NET Framework 4.8**。Plugins 依赖 MyGet feed：

```
https://www.myget.org/F/monarchsolutions/api/v3/index.json
```

## 技术栈（规划）

| 层级 | 选型 |
|------|------|
| 解析管线 | 初期可调用 FreeMote CLI；后续视需要将核心逻辑移植为 TypeScript / Rust |
| Web 运行时 | TypeScript + Canvas 2D 或 WebGL（PixiJS / 自研） |
| 构建 | Vite |
| 包管理 | pnpm |

## 目录结构（规划）

```
gal-char-anim/
├── refs/
│   └── FreeMote/          # 参考仓库（git clone，见 .gitignore）
├── packages/
│   ├── psb-parser/        # PSB → 中间格式
│   └── web-runtime/       # 浏览器渲染与 API
├── apps/
│   └── viewer/            # 开发预览 Web 应用
├── examples/              # 示例 PSB 与转换结果
└── README.md
```

## 开发路线

- [ ] 拉取 FreeMote 并用 PsbDecompile 跑通单个立绘样本
- [ ] 分析反编译 JSON 结构（图层、Motion、贴图引用）
- [ ] 定义 Web 中间格式（`CharacterSpec`）
- [ ] 实现基础分层 Canvas 渲染
- [ ] 支持表情 / 动作切换
- [ ] 参数驱动（眨眼、口型、视线跟随）
- [ ] 预览 UI 与公开 API

## 许可证与合规

- 本仓库代码：待定（开发初期）
- [FreeMote](https://github.com/UlyssesWu/FreeMote)：**CC BY-NC-SA 4.0**（非商业、相同方式共享）
  - 使用其代码或二进制发布时须附带 [FreeMote.LICENSE](https://github.com/UlyssesWu/FreeMote/blob/master/FreeMote/FreeMote.LICENSE.txt)
  - 经 FreeMote 转换的 mmo/psd 等输出亦受 CC BY-NC-SA 4.0 约束
- **请勿将本项目用于侵犯游戏版权的用途**；仅建议在自有资源或已获授权的场景下使用

## 相关链接

- [FreeMote](https://github.com/UlyssesWu/FreeMote) — PSB 工具库
- [FreeMote Wiki](https://github.com/UlyssesWu/FreeMote/wiki)
- [FreeMote.Samples](https://github.com/Dual-Vector-Foil/FreeMote.Samples) — 测试样本
- [FreeMote.NET / Viewer](https://github.com/UlyssesWu/FreeMote.NET) — 桌面渲染参考
