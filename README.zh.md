# dsh-excalidraw-canvas

[English](README.md) | 中文

把 Excalidraw 装进 DeepSeek Harness，同时给 agent 一套工具，让它读写的是
**你手上同一张画布**。左侧栏「手绘画板」是它的主页；会话里的 `.excalidraw`
文件链接、右侧 Files 树里的 `.excalidraw` 文件，点一下在右侧栏打开同一张图。
两边同时打开一张图时，后打开的那个是只读的，点「在此编辑」即可接管。

```
你：   "画一个下单架构：web → 鉴权 → 订单，订单 → 事件 → worker"
agent：excalidraw_draw(...)     →  面板自己打开并把图画出来
你：   拖一下框、改个文字                          →  自动保存
agent：excalidraw_read("checkout")  →  看到你手改的内容
agent：excalidraw_add_images([shot-1.png, shot-2.png])  →  一行排开、等间距
agent：excalidraw_edit(把 "auth" 改成 "鉴权服务")
```

## 面板能做什么

| 操作 | 说明 |
|---|---|
| 画布选择器 | 选工作区里已有的画布，或 `+` 新建一个 |
| 重新载入 | 从磁盘重读；磁盘被外部改动时优先执行**元素级三方自动合并**（保留你改过的元素、吸收外部新增/修改），仅在无法合并时弹出冲突条 |
| 适应内容 | 缩放到能看到全部内容（不改变窗口） |
| 画布主题 | 独立切换 `跟随系统 / 浅色 / 深色`（快捷键 `Shift+Alt+D` 快速翻转，跨标签同步，不影响导出图外观） |
| 全屏 | 整个面板进浏览器全屏，工具栏保留，右上角「退出全屏」或 `Esc` 退出 |
| 导出 | 预览选区或整张画布，保存到画布所在目录或下载到本地。未编辑的图片默认保留原文件，位图 Frame 按最大可见位图的像素密度导出。可切换画布尺寸或等比自定义尺寸。流程图默认 2× 并保留 24 单位内边距。 |
| 批量导出 | 多选图片或多个 Frame 默认分别打包为 ZIP。单个 Frame 默认导出合成图，也可选择分图层 ZIP。左侧「操作」保留快捷下载，分图层包按图层顺序编号，包含隐藏图层。 |
| 画布文件 | 在「导出」中选择「画布文件」，下载完整的 `.excalidraw` 或可编辑 PNG / SVG。 |
| 发送选区 | 把选中的元素渲染成图片投进对话框，停在待发送附件里由你确认 |
| 小地图 | 右下角，点/拖可移动视口，只在场景变化时重绘 |

图片默认导出选区，自动带上形状的文字标签和两端都在选区里的连线。也可以切换到整张画布。画布文件始终包含完整场景。

## 参考画廊

从画布右上角「资产库」下方打开画廊，按类别或作者查找社区作品，收藏案例、复制提示词或点「用同款」。模型版本可以手选，只有确认生成时才调用当前生图配置。图可拖到画布或聊天草稿。团队可通过[自定义索引](docs/GALLERY.md)发布案例和 Nano Banana 3 适配版本。

[DSH 官方图库](https://github.com/dake6767/dsh-image-gallery) 独立更新。插件保留咖啡价签、山谷列车和茶山贴纸三张离线示例，其他图片按需下载并缓存。

社区案例来自 [awesome-gpt-image-2](https://github.com/freestylefly/awesome-gpt-image-2)，保留[项目许可](assets/gallery/LICENSE)，第三方示例使用前请核对原作者授权。

## 我的资产

点击画布右上角「素材库」下方的「资产库」。生成、编辑和导入的图片自动收录。选中手绘作品后点「存入资产库」，下次放回画布还能继续编辑。也可以从电脑直接拖入浮层，不改动画布。

把资产拖到画布或聊天输入框，或者使用卡片上的快捷操作。聊天附件会留在草稿里。独立画布中的「发到聊天」会切回当前会话。在会话右侧栏打开画布，可以同时看到两个拖放目标。

资产库按工作区路径隔离，在 `$DSH_HOME/excalidraw-canvas/libraries` 中保留独立的本地副本，会额外占用磁盘空间。从画布删图后仍能在库里找到。删除库中的资产也不会影响已放入画布的内容。

## 安装

需要 DeepSeek Harness **0.2.2-rc.5**（写在 `engines.dsh` 里），从源码构建需要 Node `>=20`。
运行时不会下载任何东西：浏览器包是预构建的，React 取自页面的模块表。

```sh
dsh plugin --profile web add dsh-excalidraw-canvas@latest
```

`0.6.0` 已在 npm 上，装下来不用构建，预构建的浏览器包就在 tarball 里。从 GitHub 装也行：

```sh
dsh plugin --profile web add github:dake6767/dsh-excalidraw-canvas
```

桌面版把 `--profile web` 换成 `--profile desktop`。

装完重启 DSH，并**硬刷新浏览器**（Cmd/Ctrl+Shift+R）：客户端包 id 跟改名前的版本不同，
开着的旧标签会继续用旧包。

也可以直接在 DSH 里用**插件 → 添加插件**（即 `plugin_manager` 的 `install_bundle`），
它接受同样的 npm 名，也接受本地路径。

<details>
<summary><strong>其他安装方式</strong></summary>

```sh
# 本地目录（live link）：改完源码跑 npm run build，再禁用/启用一次
dsh plugin --profile web add /path/to/dsh-excalidraw-canvas

# 用 npm pack 打出来的 tarball
dsh plugin --profile web add ./dsh-excalidraw-canvas-0.6.0.tgz

# 直接从仓库装
dsh plugin --profile web add github:you/dsh-excalidraw-canvas
```

`dsh plugin` 把参数直接转给 profile 目录里的 pnpm，所以 `remove`、`update` 一样可用：
`dsh plugin --profile web remove dsh-excalidraw-canvas`。

配置行写在 `cordis.patch.yml`（插件 id 是 `excalidraw-canvas`），profile 自己的
`cordis.patch.yml` 可以覆盖它，例如改成 `directory: plans` 把画布存到别处。

</details>

## 目录结构

| 路径 | 作用 |
|---|---|
| `index.js` | 宿主半边：画布存储、操作队列、HTTP 路由、六个 agent 工具 |
| `mermaid.js` | `excalidraw_mermaid` 用的 Mermaid 读取器（无 DOM、无依赖） |
| `src/client/` | 浏览器半边：面板、标签类型注册、场景构建 |
| `lib/client.js` | 浏览器包（由 `scripts/build.mjs` 生成） |
| `lib/host-runtime.js` | 内置的 `defineTool` 与配置 schema（由 `scripts/build-host.mjs` 生成） |
| `lib/host-diagram.js` | 纯 Node 宿主侧画图引擎包，用于面板关闭时后台直接落盘 |
| `src/host/` | 纯 Node Excalidraw v2 序列化层、`.excalidraw.png`/`.excalidraw.svg` 内嵌场景编解码、并发写重试与无头 Chrome 导出器 |
| `src/shared/` | 元素级三方合并模块（`scene-merge.js`） |
| `test/` | `node:test` 自动化单元测试与宿主端到端测试（`npm test`） |
| `assets/fonts/` | Excalidraw 的手写字体，由宿主提供 |
| `locale/`、`icon.svg`、`docs/DETAIL.md` | 插件管理器的元数据 |
| `skills/excalidraw-design/SKILL.md` | 视觉设计与作图规范，注册为 `/excalidraw-design` 技能 |

## 构建与测试

```sh
npm install
npm run build           # 浏览器包 + 宿主运行时 + 宿主画图引擎
npm test                # node:test 自动化测试（三方合并、.excalidraw.png/.svg 编解码与端到端、独立主题偏好）
npm run check           # 一键运行 npm test + 以下全部 5 项自检
npm run check:hooks     # React Hook 依赖声明顺序检查
npm run check:layout    # 布局计算自检（15 种布局 + 分组）
npm run check:selection # 选区推导自检（标签、连线、已删除元素）
npm run check:mermaid   # Mermaid 解析自检（8 种图型）
npm run check:headless  # 后台无面板执行与导出端到端自检
```

然后在 DSH 里安装这个目录：**插件 → 添加插件**，或让 `plugin_manager`
的 `install_bundle` 指向本目录。配置行写在 `cordis.patch.yml`。

## 配置

| 字段 | 默认值 | 含义 |
|---|---|---|
| `directory` | `excalidraw` | 画布目录，相对会话工作目录 |
| `openOnDraw` | `true` | agent 画图时是否自动打开面板 |
| `applyTimeoutMs` | `8000` | 一次工具调用等待面板执行的最长时间 |
| `exportTimeoutMs` | `20000` | 一次导出等待浏览器渲染的最长时间 |

## 两边是怎么协作的（含后台执行）

当目标画布的面板**处于打开状态**（由面板每秒 `/api/ops` 心跳感知）时，宿主会把操作派发给实时编辑器执行，保留撤销栈与手动编辑状态。

当面板**未打开**（或运行在 CLI、子代理、后台任务中）时，不再干等或只排队：
- `excalidraw_draw`、`excalidraw_mermaid`、`excalidraw_edit`、`excalidraw_add_images` 会通过纯 Node 引擎（`lib/host-diagram.js`）在宿主侧**毫秒级直接执行并原子落盘**标准 `.excalidraw` v2 文档，同时在浏览器开着时仍通知侧栏自动打开。
- `excalidraw_export` 会自动回退调用本机无头 Chrome/Chromium/Edge（直接复用已打包的 `lib/client.js` 与离线字体，可通过 `EXCALIDRAW_CHROME_PATH` 指定浏览器路径），在后台直接产出 PNG / SVG。

画布文件既可以是普通的 `.excalidraw` JSON 文档，也可以是原生内嵌场景的**可编辑图片**（`.excalidraw.png` / `.excalidraw.svg`，使用 Excalidraw 官方 PNG `tEXt` chunk / SVG `<metadata>` 格式）：写进 Markdown/README 可直接当图看，拖回插件、excalidraw.com、VS Code 或 Obsidian 又能继续编辑。人机并发修改时自动按元素级三方合并，且画布主题可独立于 DSH 外壳切换（`Shift+Alt+D`）。

## 作图约定

图要「论证」而不是「陈列」：把文字遮住，结构本身还得说得出这件事。完整方法论在
`skills/excalidraw-design/SKILL.md`——同构检验与教学检验、什么时候该上真实样例而不是占位符、
容器的成本与用字号承担层级、形状语义表、用线做结构，以及强制的
画 → 导出 → `read_image` → 修 的循环。宿主把它注册成运行时技能，在这画画就会拿到。

`excalidraw_draw` 默认采用原汁原味的 **Excalidraw 手绘风格**（默认或 `style: "handdrawn"`）：
柔和手绘抖动线条（`roughness: 1`）、圆角卡片、温和粉彩色板与同色系描边、居中主标题与可选副标题（`title`/`subtitle`），
并自动使用打包内置的 **Excalifont + Xiaolai（小赖手写体）**，中英文均呈自然手写质感。
需要极简直线风时可显式传入 `style: "clean"`。节点支持自定义 `fontSize`（主标题 30、注释 14），无需靠堆框表达层级。

`layout` 内置 **15 种专业手绘布局**：

| `layout` | 适用场景 | 核心特性 |
|---|---|---|
| `flow`（默认） | 业务流程、请求链路 | 分层排布、边界贴合箭头、循环外环绕行 |
| `tree` | 组织架构、目录树、分类体系 | 父节点居中于子节点上方、整齐层次展开 |
| `radial` | 辐射概念图 | 根节点居中、各层级按同心圆环展开 |
| `timeline` | 阶段里程碑、版本演进 | 单轴阅读顺序排列 |
| `matrix` | 方案对比、宫格矩阵 | 按最宽标签对齐的行列网格（配 `columns`） |
| `sequence` | 接口调用、协议交互时序图 | 顶部参与者 + 垂直虚线生命线、按序彩色实/虚线箭头、跨列 `note` 说明条、`phases` 阶段背景框 |
| `er` | 数据库建模、E-R 实体关系图 | 实体表卡片（`fields` 支持 `PK`/`FK`/`UK` 彩色标识与右对齐类型）+ 原生鸦足法 `cardinality` 基数箭头 |
| `swimlane` | 跨部门/跨角色泳道流程图 | 连续角色泳道（`groups`，默认横向左标题 / 支持纵向顶标题）、跨泳道阶段列对齐、四级防遮挡正交折线 |
| `state` | 订单/支付/审批状态机 | 实心起点圆（`start`）、双环终点圆（`end`）、状态行为区（`description`）、双向流转自动错开弧线 |
| `class` | UML 类图、模块接口设计 | 三段式类卡片（`stereotype`/`attributes`/`methods`）+ Excalidraw 原生 UML 关系箭头（`relation`） |
| `mindmap` | 知识拆解、方案头脑风暴 | XMind 风格水平曲线思维导图（4+ 分支自动左右均衡或 `LR` 单侧）、分支配色、3 层及以上无框下划线叶子 |
| `quadrant` | 优先级评估、四象限分析 | 四色柔和象限面板（`quadrants`）、X/Y 坐标轴（`xAxis`/`yAxis`）、数据点自动防碰撞排斥 |
| `gantt` | 版本排期、项目甘特路线图 | 左侧分组轨道、顶部日期/周次刻度 + 虚线网格、圆角任务条、菱形里程碑、`today` 当前线与防遮挡依赖折线 |
| `funnel` / `pyramid` | 转化漏斗、测试金字塔 | 闭合多边形手绘梯形（金字塔顶层为三角形）+ 右侧虚线引导指标标注（`description`） |

画之前会自动推开重叠元素，显式 `x`/`y` 永远优先。完整视觉设计与作图方法论注册为 `/excalidraw-design` 技能（`skills/excalidraw-design/SKILL.md`）。

## 分组容器（`groups`：分层、分栏、嵌套子区与侧边栏）

`excalidraw_draw` 的 `groups` 覆盖架构分层与多栏讲解图：
- **纵向架构分层（`direction: "TB"`，默认）** 与 **横向并列分栏（`direction: "LR"`）**：柔和粉彩圆角容器 + 居中标题，等宽（`TB`）或等高（`LR`）对齐，层间/栏间留足箭头呼吸空间。
- **2 层嵌套子区（`parent`）**：支持大框套虚线子区（如 `生产环境 VPC` 内嵌套 `公有子网` / `私有子网` / `数据子网`）。
- **全高侧边贯通栏（`side: "left" | "right"`）**：在主分层左侧或右侧挂一条纵贯全层的侧栏（如 `可观测 & 安全`、`IAM 鉴权`）。
- **同色系卡片**：分组内未指定颜色的卡片自动采用极浅微染底色 + 父分组同色描边，告别刺眼黑框；箭头可直接指向 `<groupId>` 或 `group:<groupId>`。

```json
groups: [
  { "id": "vpc", "label": "生产环境 VPC", "color": "tintGray" },
  { "id": "priv", "label": "私有子网", "color": "tintGreen", "parent": "vpc", "children": ["api", "worker"] },
  { "id": "obs", "label": "可观测 & 安全", "color": "tintTeal", "side": "right", "children": ["prom", "elk"] }
]
```

## Mermaid 转手绘 Excalidraw

`excalidraw_mermaid` 可直接将粘贴进来的 Mermaid 代码在宿主侧解析并转为手绘风格 Excalidraw 画布，原生支持 **8 大常用 Mermaid 图型**：

- `flowchart` / `graph` — `[]` `()` `(())` `{}` `[(db)]` 形状、`-->` `---` `-.->` 连线与 `|边标签|`
- `sequenceDiagram` — `participant`/`actor`、`->>>`/`-->>`/`->`、`Note over/left of/right of`、`rect`/`loop`/`alt`/`opt` 阶段框
- `erDiagram` — 实体字段块（`type name PK/FK/UK`）与鸦足法关系（`||--o{`、`||--|{`、`}|..|{` 等）
- `stateDiagram` / `stateDiagram-v2` — `[*]` 起止圆点、`state "别名" as Id`、`Id : 行为说明` 与状态流转
- `classDiagram` — `class` 定义块、`<<stereotype>>`、属性/方法、`<|--`/`<|..`/`*--`/`o--`/`-->`/`..>`
- `mindmap` — 缩进层级主题树，自动渲染为水平曲线思维导图
- `quadrantChart` — `title`、`x-axis`/`y-axis`、`quadrant-1..4` 与 `[x, y]` 散点
- `gantt` — `title`、`section`、`YYYY-MM-DD`、`Xd`/`Xw` 工期、`after <id>`、`:done`/`:active`/`:crit`/`:milestone`

不支持的类型（如 `pie`、`journey`）会明确报错说明原因；无需打包 3.4 MiB 的 Mermaid 渲染器。

## AI 生图、分层 SVG、硬遮罩局部重绘与高清放大

面板里的 AI 入口走可插拔 **Image Backend**（Gemini Nano Banana 3 / OpenAI 兼容 / 本地 CLI），统一暴露为 `excalidraw_generate_image`（同时支持画布 UI 按钮与 `/excalidraw-design` 自然语言触发）：

点击画布底部的 **AI 生图**，输入提示词，选择生成类型、模型和比例。支持的模型还可以指定分辨率。点「生成」或按 Cmd/Ctrl + Enter 直接生成到当前画布。Esc 收起面板，草稿保留到离开当前画布为止。生图不会发送对话消息。

选中画布上的图片后，展开「AI 生图」，点「添加选中图片」即可引用。也可以从资产库或画廊拖入多张图片，或在面板里粘贴图片。画廊的「用同款」会带入提示词，勾选「附上示例图」才会同时引用示例图。

选中图片，点「拆图层」可以选择两种结果。

- **改文字** 会直接调用分层模型，在原图旁生成可编辑稿。双击文字，或选中 Frame 后在左侧「图层」选择标题、价格或规格进行修改。改字无需再次调用模型。「检查底图」仅预览隐藏文字后的画面，便于核对旧字残影，不会改变保存内容。
- **拆素材** 会把图片和分层说明放入对话草稿，确认发送后再处理。需要保留主体与文字的穿插关系或逐层编写要求时，展开「更多拆分方式」。

选中文字后，侧栏会显示分层 SVG 声明的字体与字重（如有）。画布优先匹配支持的同名字体，缺失时按风格替代。可单独替换这一层的字体。声明值可能来自模型推断，字重也可能近似。

分层结果取决于模型。请核对价格、单位、字形和被遮挡的文字。路径、印在商品上的字和位图里的字无法直接编辑。图层栏下载的原始 SVG 不包含后续画布改动，继续编辑请保留画布文件。

- **文字可编辑的分层海报（Layered SVG，`mode: "svg_layering"`）**：调用 Gemini Nano Banana 3 的 `SVG_LAYERING` 能力（[官方接口](https://aistudio.google.com/docs/image-generation#svg-layering)使用 `v1beta/interactions`，中转服务优先尝试 `:generateContent`），由纯 Node 解析器拆解为单个混合 **Layer Frame**——`<image>` 底图存入 `.excalidraw-assets/`，相邻矢量图形按 Z 轴三明治合并并保留 `<defs>` 渐变/滤镜，将识别出的 `<text>`/`<tspan>` 字段转为**可直接双击修改的原生 Excalidraw 文本**；原始未改动 `.svg` 保留在外置资产目录，图层面板头部支持一键「下载原 `.svg`」（可直接导入 Figma / Illustrator）。官方插件设置内置「在线海报字体」（默认按需加载中文网字计划分片字体，单张海报约 20–50 KB，支持切换仅本地或自定义 CSS，离线静默回退）。
- **硬遮罩局部重绘（Hard Mask Inpainting，`mode: "inpaint"`）**：直接在画布图片上用画笔圈选/涂抹或画几何形状，一起选中（或选中所在 Frame）后选区悬浮条会自动切换为「局部遮罩重绘」；闭合/近似闭合画笔默认自动填充内部并外扩描边，栅格化为与原图等分辨率的严格二值黑白 PNG 遮罩，遮罩外像素严格锁死不动，`replace` 模式自动清理临时笔迹（支持 `Cmd+Z` 撤销）。
- **高清放大（Image Upscale，`mode: "upscale"`）**：支持单图一键 `2K` / `4K` 无损构图放大，`.excalidraw-assets/` 中的无损原图保持不动。
- **原生透明底 RGBA（`transparent: true`）**：Gemini 通道原生传递 `imageConfig.background = "transparent"`，显著提升透明贴纸与素材抠图质量。
- **图层分解（`mode: "decompose"`）与前景物体分割（`mode: "segment"`）**：`decompose` 一次请求返回 3–6 张全画幅已配准图层（第 1 张为不透明底板，其余为透明前景）；对真实照片前景建议使用 `segment` 保留原像素位置与比例（实测咖啡馆照片里 `decompose` 会将桌子旋转放大约 1.45 倍，而 `segment` 可精确叠回底板）。可靠配方：先出底板，再对每个前景物体调用 `segment`。画布放置建议用默认尺寸（2K 图层每张约 9 MB），2K/4K 留给 `exportDir`。

```jsonc
// 示例：mode: "decompose"（一次请求拆 3–6 层）或 mode: "segment"（逐前景物体原位分割）
{
  "mode": "segment",
  "reference": { "elementId": "image-abe2669c" },
  "items": [
    { "layerId": "L3", "role": "subject", "description": "the seated woman holding the iced coffee" },
    { "layerId": "L4", "role": "foreground", "description": "the wooden table with the open book and the water glass" }
  ]
}
```

## 已知限制

- 面板关闭时的后台 `excalidraw_export`（导出 PNG/SVG）需要本机安装 Chrome/Chromium/Edge（或配置 `EXCALIDRAW_CHROME_PATH`）；其余全部画图、读取、编辑、Mermaid 转换与插图操作均为纯 Node.js 执行，无需浏览器。
- `excalidraw_export` 的 PNG 默认 2×，可用 `scale: 1–4` 换倍数；
  1× 是「一个场景单位一个像素」，手绘图会显得糊。
- Mermaid 为轻量级宿主解析器，覆盖上述 8 种主流图型（暂不支持 flowchart `subgraph` 容器、`classDef` 样式、`pie`、`journey`）。
- 冲突只报告、不自动合并。
- 包里带了 Excalidraw 的字体（约 16 MB，其中 209 个 Xiaolai 分片用于中文手写体）：14.8 MB 的包换来绘制时零网络请求。
- `excalidraw_export` 始终导出整张画布，它不知道你在界面上选了什么；
  「只导出选中」是面板按钮的行为。
