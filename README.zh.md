# dsh-excalidraw-canvas

[English](README.md) · **中文** · [npm](https://www.npmjs.com/package/dsh-excalidraw-canvas) · [灵感库](https://github.com/dake6767/dsh-image-gallery)

在 DeepSeek Harness（DSH）里和 Agent 共用一张 Excalidraw 画布，画系统架构，也做视觉设计。

| [架构与流程图](#架构与流程图) | [图片与海报设计](#图片与海报设计) |
| :---: | :---: |
| [<img src="docs/examples/checkout-zh.excalidraw.png" width="440" alt="商城下单架构，客户端连接订单服务与履约系统">](docs/examples/checkout-zh.excalidraw.png) | [<img src="https://raw.githubusercontent.com/dake6767/dsh-image-gallery/main/images/nb3-running-depth.jpg" width="440" alt="橘红跑鞋与 STRIDE 标题穿插的运动海报">](https://raw.githubusercontent.com/dake6767/dsh-image-gallery/main/images/nb3-running-depth.jpg) |
| **商城下单架构** · 拖动节点、修改连线 | **跑鞋海报** · 用参考图创作、拆层改字 |

## 安装

在 DSH 的「插件 → 添加插件」中输入 `dsh-excalidraw-canvas@latest`。如果已安装 DSH 命令行，也可以运行下面的命令。

```sh
dsh plugin --profile web add dsh-excalidraw-canvas@latest
```

桌面版将 `web` 换成 `desktop`。npm 包已包含构建产物。按 DSH 提示重启或刷新，打开左侧「手绘画板」。也可以在对话或文件树中点击 `.excalidraw` 文件，在右侧栏边聊边画。两处打开同一文件时，点「在此编辑」切换编辑位置。

<details>
<summary>DSH 与 Node.js 版本要求</summary>

插件声明的 DSH 版本范围为 `>=0.2.2-rc.5 <0.3.0`。[DSH 的版本检查](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/boot/app-boot/src/plugin-compatibility.ts) 会把预发布版纳入范围。插件自身要求 Node.js 20 及以上。通过 npm 启动 DSH 时，还需满足对应宿主的 Node.js 要求。

| DSH 版本 | 宿主要求的 Node.js | 插件兼容情况 |
| --- | --- | --- |
| `0.2.2-rc.5` | `>=24.9.0` | 当前构建和开发基线 |
| `0.3.0-rc.1` | `^24.22.3` 或 `>=26.13.1` | 通过版本检查。已单独验证工具注册和 React 19 面板加载，尚未完成完整宿主验收 |
| `0.3.0` 正式版及以上 | — | 超出当前声明范围 |

</details>

### 无浏览器生图与改图

DSH 按运行环境（profile）加载插件。使用命令行时，在 `headless` 下单独安装。若从 SDK 或 ACP 调用，把安装命令中的 `headless` 换成实际使用的 `sdk`、`sdk-minimal` 或 `acp`。

```sh
dsh plugin --profile headless add dsh-excalidraw-canvas@latest
dsh --profile headless "用 Nano Banana 3 生成一张海边灯塔插画，返回文件路径"
dsh --profile headless "把工作区 photos/lighthouse.png 改成夜景，保留原构图"
```

共用同一个 `DSH_HOME` 时，可以复用画布里保存的生图配置。独立部署时，也可以通过宿主环境设置 `EXCALIDRAW_IMAGE_PROVIDER`、`EXCALIDRAW_IMAGE_MODEL`、`EXCALIDRAW_IMAGE_BASE_URL` 和 `EXCALIDRAW_IMAGE_API_KEY`。已保存的配置优先。工具参数 `profile` 选择的是生图配置，例如你为 GPT Image 设置的名称。

- **生图**可省略画布名。插件会在后台创建 `.excalidraw` 文件，默认返回原图路径、画布路径和图片元素 ID。
- **改图**可用工作区图片、DSH 附件，或已保存的画布名和图片元素 ID。远程调用时，路径相对于运行 DSH 的工作区。
- **当前选区**需要打开面板。渲染手绘选区或导出整张画布仍需浏览器，直接生图和改原图无需浏览器。

### 在 DSH 对话中使用技能

可以直接描述需求，也可以用命令指定技能。

| 任务 | 技能 | 示例 |
| --- | --- | --- |
| 架构图、流程图、Mermaid | [`/excalidraw-diagrams`](skills/excalidraw-diagrams/SKILL.md) | `/excalidraw-diagrams 画出下单、锁定库存和发货的流程图` |
| 生图、改图、海报拆层、GIF | [`/excalidraw-design`](skills/excalidraw-design/SKILL.md) | `/excalidraw-design 用 GPT Image 2.6 把选中的潜艇做成循环 GIF` |

没有打开画布时，可把“选中的潜艇”换成工作区图片路径或随消息附图。

## 架构与流程图

直接在 DSH 对话里描述系统，或粘贴 Mermaid 代码，让 Agent 转成可编辑的节点和连线。绘图和导出无需配置生图模型。

打开「灵感库 → 图表」，可离线使用 23 个模板，包括嵌套架构图、泳道图、UML 类图、甘特图、漏斗图和测试金字塔等。按分类筛选或搜索图中文字，点「详情」可放大查看。点击「插入图表」避开已有内容，也可以直接拖到指定位置。节点、文字和连线可直接编辑。

每个模板都附有绘图提示词。点击「复制提示词」，或在详情里点「填入对话」，将示例中的业务名称、数据和步骤换成自己的，再发送给 DSH。提示词默认要求新建画布。

### 画一张商城下单架构图

> 新建 checkout 画布，画三列。左边是网页商城、iOS 和 Android 客户端。中间是订单服务，从上到下依次为下单接口、锁定库存、写入订单。右边是订单履约，消息进入队列后仓库打包，再通知买家。用箭头连接这三组。

也可以直接[打开首页架构图](docs/examples/checkout-zh.excalidraw.png)，下载原始 PNG，用插件打开其中的 Excalidraw 场景。试着将「仓库打包」改为「门店自提」，再让 Agent 在通知买家前增加一个取货码生成步骤。

### 把 Mermaid 转成流程图

将下面的代码发给 Agent，要求转成 Excalidraw 流程图。转换后可以拖动判断节点，双击修改分支文字。

```mermaid
flowchart LR
  A[提交订单] --> B{有库存吗}
  B -->|是| C[锁定库存]
  C --> D[创建订单]
  B -->|否| E[提醒补货]
```

<details>
<summary>展开查看 15 种布局、分组示例和 8 类 Mermaid 输入</summary>

`excalidraw_draw` 默认使用手绘线条、圆角卡片和随包提供的 Excalifont 与小赖手写体。用 `style: "clean"` 切换到直线和无衬线字体。节点支持单独设置 `fontSize`，整张图可以设置 `title` 和 `subtitle`。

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

画之前会自动推开重叠元素，显式 `x`/`y` 永远优先。

#### 分组容器

用 `groups` 把同一层的节点排在一起。`direction: "TB"` 让各层上下排列，`"LR"` 让各栏左右并排。用 `parent` 指定父组，或用 `side` 添加贯穿各层的侧栏。连线可以直接指向分组 ID 或 `group:<groupId>`。

```json
{ "groups": [
  { "id": "vpc", "label": "生产环境 VPC", "color": "tintGray" },
  { "id": "priv", "label": "私有子网", "color": "tintGreen", "parent": "vpc", "children": ["api", "worker"] },
  { "id": "obs", "label": "可观测 & 安全", "color": "tintTeal", "side": "right", "children": ["prom", "elk"] }
] }
```

#### Mermaid 转手绘 Excalidraw

宿主解析以下 8 类 Mermaid 输入。

- `flowchart` / `graph` — `[]` `()` `(())` `{}` `[(db)]` 形状、`-->` `---` `-.->` 连线与 `|边标签|`
- `sequenceDiagram` — `participant`/`actor`、`->>`/`-->>`/`->`、`Note over/left of/right of`、`rect`/`loop`/`alt`/`opt` 阶段框
- `erDiagram` — 实体字段块（`type name PK/FK/UK`）与鸦足法关系（`||--o{`、`||--|{`、`}|..|{` 等）
- `stateDiagram` / `stateDiagram-v2` — `[*]` 起止圆点、`state "别名" as Id`、`Id : 行为说明` 与状态流转
- `classDiagram` — `class` 定义块、`<<stereotype>>`、属性/方法、`<|--`/`<|..`/`*--`/`o--`/`-->`/`..>`
- `mindmap` — 缩进层级主题树，自动渲染为水平曲线思维导图
- `quadrantChart` — `title`、`x-axis`/`y-axis`、`quadrant-1..4` 与 `[x, y]` 散点
- `gantt` — `title`、`section`、`YYYY-MM-DD`、`Xd`/`Xw` 工期、`after <id>`、`:done`/`:active`/`:crit`/`:milestone`

不支持的类型（如 `pie`、`journey`）会报错。流程图中的 `subgraph` 和 `classDef` 会被忽略。

</details>

## 图片与海报设计

### 从跑鞋海报开始

在右上角「灵感库」搜索 `STRIDE`，打开「跑鞋穿过大标题」。点「用同款」带入提示词，试着把标题换成 `SPRINT`。要让模型同时参考海报构图，勾选「附上示例图」。预览图是平面图片，想直接修改其中的文字，需要先拆图层。

### 配置与生成

1. 在插件设置的「AI 生图后端」中添加 Gemini、OpenAI 兼容服务、火山方舟或本地命令。可分别指定主生图和分层精修的默认配置。分层 SVG、遮罩重绘、拆分、分割和高清放大需要支持对应能力的 Gemini 配置。
2. 打开画布底部「AI 生图」。输入提示词，选择「普通图片」「可编辑文字」或「自定义多图层」，再选择模型、比例和可用的分辨率。参考图可以粘贴、从资产库拖入，或选中画布上的图片后点「添加选中图片」。
3. 点「生成」或按 `Cmd/Ctrl + Enter`，结果直接放上画布。生成时可以继续移动画布。`Esc` 收起面板，离开当前画布前会保留草稿。

生成和重绘会把提示词及所用参考图交给选定的后端，可能产生费用。画布生图不会自动发送聊天消息。密钥请在设置中填写，配置保存在 `$DSH_HOME/excalidraw-canvas/image-settings.json`。

**GPT Image** 选择 OpenAI 兼容后端，默认模型为 `gpt-image-2.6-flare`。通过 [12AI](https://doc.12ai.org/docs/api/gpt-image) 实测了文生图、透明背景和单图、多图编辑。使用 12AI 时，将 Base URL 设为 `https://cdn.12ai.org/v1` 并填写该平台的密钥。OpenAI 官方端点仅做了离线请求格式测试。

**GIF 动图** 在「AI 生图」选择已开通 GIF 的 GPT Image 2.6 Flare 或 Sunburst 配置，输出选「GIF 动图」。描述动作和循环方式，也可以添加静图作为参考。调整帧数和每帧时长即可查看单次循环时长。默认 9 帧，每帧 200 毫秒。GIF 生成不支持透明背景。

画布默认显示首帧，悬停可预览。点击左上角的 GIF 角标持续播放，再点一次停止。每个画布同时播放一张。系统启用「减少动态效果」时，请点击角标播放。选中未裁剪、未变形的单张动图，下载原文件可保留动画。整张画布导出为 PNG 时只保留静态画面。

### 修改已有图片

| 想做什么 | 画布操作 |
| --- | --- |
| 修改海报价格 | 选图 → 拆图层 → 改文字。模型在原图旁生成可编辑稿。双击文字或在左侧「图层」修改字段，后续改字无需重新生图。「检查底图」可以检查残留旧字。 |
| 分离背景、主体和装饰 | 选图 → 拆图层 → 拆素材。先在聊天草稿里调整拆分要求，确认发送后再处理。可在 Frame 图层栏拖动排序、隐藏或锁定图层。 |
| 只改局部颜色 | 用画笔圈住区域，或画形状覆盖它。同时选中图片和标记，点「局部遮罩重绘」。完成后检查边界和遮罩外细节。 |
| 放大单张图片 | 选图 → 高清放大 → 2K 或 4K。模型可能重绘细节，建议保留原图对照。 |

只有识别成文字层的内容才能直接编辑。字体和字重可能近似，可在侧栏调整。拆层后请检查文字、遮挡和位置。透明背景也不保证玻璃等材质半透明。[体验券示例](https://github.com/dake6767/dsh-image-gallery/blob/main/vol-2.md#nb3-ticket)提供分层 SVG。图层栏下载的原始 SVG 保留模型输出，后续修改请用「画布文件」保存。

### 固定机位，分步改造旧车站

在右上角「灵感库」中点「刷新灵感库」，搜索「第二辑」。打开「旧站花店」，点「查看来源」下载每一步的底图和提示词。

| ① 空车站 | ② 在圆钟下加包花台 | ③ 在绿柱旁加花桶 |
| --- | --- | --- |
| ![空车站](https://raw.githubusercontent.com/dake6767/dsh-image-gallery/main/images/nb3-station.jpg) | ![加入包花台](https://raw.githubusercontent.com/dake6767/dsh-image-gallery/main/images/nb3-station-counter.jpg) | ![加入花桶](https://raw.githubusercontent.com/dake6767/dsh-image-gallery/main/images/nb3-station-florist.jpg) |

[这组 Nano Banana 3 案例](https://github.com/dake6767/dsh-image-gallery/blob/main/vol-2.md#nb3-station-florist)每次只用上一步的结果作参考。要复现最后一步，请把第二张图拖入「AI 生图」，再用第三步的提示词。对照圆钟、窗框和地砖，看看机位是否稳定。

<details>
<summary>灵感库来源、离线示例与自定义索引</summary>

在灵感库中可以收藏案例、复制提示词，或将图片拖入画布和聊天草稿。案例上的模型标签不会切换你的生图配置。

[DSH 官方灵感库](https://github.com/dake6767/dsh-image-gallery)独立更新，每天首次打开时检查更新。随包提供咖啡价签、山谷列车和茶山贴纸三张离线示例，其他图片按需下载并缓存。社区案例来自 [awesome-gpt-image-2](https://github.com/freestylefly/awesome-gpt-image-2)（[项目许可](assets/gallery/LICENSE)）。使用第三方内容前请核对原作者授权。团队可添加[自定义索引](docs/GALLERY.md)。

</details>

## 画布通用操作

### 编辑与协作

画布会自动保存。选中元素，点「把选区发到对话框」将选区作为附件放进草稿，确认后再发送。用右下角小地图移动视口，点「适应内容」查看全图。按 `Shift+Alt+D` 切换明暗主题，导出外观保持不变。

### 复用资产

**资产库**保存自己的作品。生成、编辑和导入的图片自动收录。选中手绘图后点「存入资产库」，以后放回画布仍可编辑。也可将文件直接拖入资产库。资产可下载、拖到画布或添加到聊天草稿。在会话右侧栏打开画布，可以同时看到画布和聊天输入框。

「资产库 → 图表」自动收录有节点和连线或多个带标签形状的画布，也能识别漏斗图和金字塔图中的分组图层。每张画布保留一份最近识别到的图表，可以搜索节点文字。选中部分图表点「存入资产库」，会额外保存独立副本。支持下载可编辑的 `.excalidraw` 文件或 PNG，发到对话时使用 PNG 预览。

资产库按工作区路径隔离，在 `$DSH_HOME/excalidraw-canvas/libraries` 保留独立副本，会额外占用磁盘空间。删除画布上的图片仍可从库中找回。删除库中资产不会移除已放入画布的内容。

### 导出与备份

顶部「导出」可预览选区或整张画布，选择下载或保存到画布所在目录。

| 内容 | 默认导出方式 |
| --- | --- |
| 单张未裁剪、未加效果的图片 | 保留原文件和分辨率。仅在画布上缩小图片不会降低下载分辨率。纯图片不加内边距。 |
| 流程图、架构图 | 默认 2×，四周留 24 个画布单位。 |
| 单个 Frame | 合成图按 Frame 边界裁切。含图片时按占用面积最大的可见图片计算像素密度。可切换到分图层 ZIP。 |
| 多张图片或多个 Frame | 默认分别导出到 ZIP。左侧「操作」快捷下载多图层 Frame 时，按从前到后的顺序编号，包含隐藏图层。 |
| 可继续编辑的整张画布 | 「导出 → 画布文件」下载自包含的 `.excalidraw`、`.excalidraw.png` 或 `.excalidraw.svg`。 |

**备份项目时请保留隐藏目录 `.excalidraw-assets/`。** 默认情况下，图片和分层源文件保存在画布旁的这个目录里。单独复制工作区内的 `.excalidraw` 文件可能丢图。分享给其他人时，优先下载「画布文件」。

在「画布存储与瘦身」中可以改用单文件内嵌，或在外置模式下用 WebP 显示副本并保留原图。手写字体随包提供，在线海报字体默认按需从 CDN 加载，可改为「仅本地字体」。

## 开发参考

<details>
<summary>8 个 Agent 工具与后台执行</summary>

| 工具 | 用途 |
| --- | --- |
| `excalidraw_read` | 列出画布、最近在线的面板和已配置的生图模型。指定画布时读取元素和连线 |
| `excalidraw_draw` | 用节点、连线和分组绘制新图 |
| `excalidraw_mermaid` | 将 8 类 Mermaid 图转换为可编辑元素 |
| `excalidraw_edit` | 增删、改名、移动、改色或重排连线 |
| `excalidraw_add_images` | 插入工作区图片或对话附件，排成行、网格或图层 |
| `excalidraw_view_selection` | 查看选区快照。关闭面板后需指定元素或 Frame ID |
| `excalidraw_generate_image` | 生成、重绘、分层、分割或放大图片 |
| `excalidraw_export` | 将整张画布导出为 PNG 或 SVG，可嵌入可编辑场景 |

面板打开时，Agent 通过实时编辑器修改画布。面板关闭时，宿主可直接读写文档。后台导出和选区渲染需要本机 Chrome、Chromium 或 Edge，可用 `EXCALIDRAW_CHROME_PATH` 指定路径。并发编辑会尝试按元素三方合并，无法合并时提示处理冲突。

`excalidraw_generate_image` 默认用 `single` 生成或重绘。需要可编辑文字时用 `svg_layering`，拆成 3–6 个全画幅图层用 `decompose`，按对象提取透明前景用 `segment`。局部重绘用 `inpaint`，放大用 `upscale`。支持透明背景的模型可传 `transparent: true`。

</details>

<details>
<summary>配置项、源码构建与测试</summary>

画布默认保存在工作区的 `excalidraw/` 下。插件 ID 为 `excalidraw-canvas`，可在配置文件 `cordis.patch.yml` 中覆盖默认值。

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `directory` | `excalidraw` | 相对工作区的画布目录 |
| `openOnDraw` | `true` | Agent 作图后打开画布 |
| `applyTimeoutMs` | `20000` | 等待面板应用操作的毫秒数 |
| `exportTimeoutMs` | `20000` | 等待面板完成导出的毫秒数 |
| `imageConcurrency` | `3` | 批量生图的并发上限，可选 1–6 |

从源码开发时，在仓库根目录运行以下命令。修改客户端后需重新构建 `lib/client.js`。运行完整自检需安装 Chrome 或 Chromium。

```sh
npm ci
npm run build
npm run check
npm pack --dry-run
```

可用本地目录或 GitHub 仓库安装开发版，任选一种。卸载时运行 `dsh plugin --profile web remove dsh-excalidraw-canvas`。

```sh
dsh plugin --profile web add /path/to/dsh-excalidraw-canvas
dsh plugin --profile web add github:dake6767/dsh-excalidraw-canvas
```

</details>

[插件说明](docs/DETAIL.md) · [灵感库索引](docs/GALLERY.md) · [MIT 许可](LICENSE)
