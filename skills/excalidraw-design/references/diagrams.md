# Editable diagrams

Use `excalidraw_draw` for structured nodes, groups and edges. Use `excalidraw_mermaid` for supported Mermaid input. Read an existing scene and use `excalidraw_edit` for targeted changes. Both creation tools default to replacing the document, so choose a new name or pass `mode: "merge"` when adding content.

#### Pick the depth before drawing

| Depth | Use for | What it looks like |
|---|---|---|
| Conceptual | mental models, philosophy, a quick overview | abstract shapes, sparse labels, relationships |
| Technical | a real system, protocol, or tutorial | concrete names, sample data, real method names |

For the technical depth, look the facts up first and put them in the diagram. "Protocol" → "Frontend" teaches nothing; `RUN_STARTED / STATE_DELTA` → `createA2UIMessageRenderer()` teaches the design. Never invent a name you could have checked.

#### Evidence beats placeholders

A technical diagram earns its space by showing what the thing actually looks like. This build has no syntax highlighting and no monospace switch, so evidence is short by nature — two to four lines, exact strings:

- `{ id: "evt_9f2", type: "order.paid", amount: 4200 }` on a `gray` node whose label starts with a marker line, instead of a box reading "Event payload".
- The real endpoint `POST /v1/orders` instead of "API".
- A numbered sequence of real step names instead of "Step 1..4".
- A screenshot via `excalidraw_add_images` when the artifact is a UI, not text.

#### Containers are a cost

Text does not need a box to be important. Default to a `text` node; wrap something only when it is a focal point, a group boundary, or something an arrow must attach to. Keep well under a third of your text inside containers, and build hierarchy with size instead: `fontSize: 30` for the hero, 20 for a body node, 14 for an annotation (`excalidraw_edit` can set it on existing elements).

### Shape, line, color

Shapes carry meaning; pick the one that mirrors the behaviour.

| Concept | Shape | Note |
|---|---|---|
| label, description, annotation, section title | `text` | free-floating; typography is enough |
| start, trigger, input, end, output | `ellipse` | soft endpoint |
| process, action, step | `rect` / `round` | the work happens here |
| yes/no question | `diamond` | one short line, `width: 320, height: 150` |
| abstract context, memory, "a conversation" | `ellipse`, overlapping | fuzzy by nature |
| hierarchy (tree, timeline) | `text` + edges with `arrow: "none"` | lines are structure, not decoration |

Colors are semantics, not decoration. The palette is fixed by the tool:

| Color | Reach for it when the node is |
|---|---|
| `green` | success, a healthy start or finish |
| `red` | error, refusal, the terminal "retry" node |
| `blue` | the system under discussion, the main path |
| `yellow` | a decision or a caution |
| `violet` | an external service, a model, something you do not control |
| `orange` | asynchronous work, a side effect, a queue |
| `teal` | a store: database, cache, log |
| `gray` | evidence, annotation, a de-emphasised aside |
| `white` | a container the reader should read through |

Style is a single switch: **default (`style: "handdrawn"` or omitted)** draws authentic Excalidraw sketches — gentle hand-drawn wobble (`roughness: 1`), soft rounded corners, harmonious pastel fills with matching colored borders, and the **Excalifont + Xiaolai** handwriting typeface (so both English and Chinese feel hand-lettered). Use `style: "clean"` (`roughness: 0`, sans-serif, crisp corners) **only** when the user explicitly asks for a flat/straight-line corporate style. Opacity stays 100 — hierarchy comes from size, colour and spacing, never from fading.

Add a centered `title` (and an optional muted `subtitle`, e.g. `"过去的问题 -> 新工作流 -> 最终效果"` or `"接入层 -> 处理层 -> 存储与运维"`) so the whole diagram frames cleanly like a visual explainer.

Edges accept an optional `color` (`yellow`, `blue`, `green`, `orange`, `red`, `violet`, `teal`, `gray`) to tint arrows inside a coloured section (e.g. warm yellow arrows connecting steps inside a `tintYellow` column).

Lines as structure: a timeline is one `arrow: "none"` edge with small text nodes beside it; a tree is a trunk edge plus branch edges, labels free-floating. Give those explicit `x`/`y` via `excalidraw_edit` when the automatic layer layout would stack them.

### Choosing the layout

| `layout` | Use it for | What it does |
|---|---|---|
| `flow` (default) | a process, a request path, a state machine | ranks the nodes along the arrows; a cycle routes outside |
| `tree` | org chart, file tree, taxonomy, "where does this live" | a parent centred over its children, siblings in a row |
| `radial` | a mind map, a concept and its facets | the first node at the centre, each level on a ring |
| `timeline` | phases, releases, a sequence of states | one line in reading order, edges drawn but not ranked |
| `matrix` | a comparison with no arrows, a 2×2, a feature grid | a grid of cells sized by the widest label; set `columns` |
| `sequence` | protocol/API handshakes, multi-actor interaction flows | top participants + dashed lifelines + chronological arrows, spanning `note` pills, and `phases` frames |
| `er` | database schemas, domain data models, entity relationships | tinted entity table cards with PK/FK/UK badges & right-aligned types, joined by native crow's foot connectors |
| `swimlane` | cross-department workflows, role-based approval/fulfillment flows | contiguous role lanes (`groups`) with left/top headers, stage-aligned columns across lanes, and obstacle-free orthogonal elbow arrows |
| `state` | lifecycles, order/payment/approval state machines | solid start dot, bullseye end ring, state cards with optional `description`, and bowed non-overlapping bidirectional transitions |
| `class` | OOP hierarchies, SDK/plugin interfaces, domain models | 3-compartment UML cards (`stereotype`/`attributes`/`methods`) with native UML arrowheads (`relation`) |
| `mindmap` | topic breakdown, brainstorming, knowledge maps | XMind-style horizontal curved branches (left/right balanced or LR), colour-coded by branch, borderless underlined leaves at depth 3+ |
| `quadrant` | priority matrix, tech evaluation, 2×2 positioning | 4 pastel quadrants with corner titles, X/Y coordinate arrows, and collision-repelled hand-drawn data pills |
| `gantt` | release roadmap, sprint/project schedule | left section tracks, top timeline ticks + dashed grid, rounded task bars, milestone diamonds, optional `today` marker |
| `funnel` / `pyramid` | conversion funnels, test pyramid, layered maturity models | stacked hand-drawn trapezoids (or apex-to-base pyramid) with optional right-side metric/description callouts |

Explicit `x`/`y` still win over every strategy, so a section can be pinned afterwards with `excalidraw_edit`. Whatever the strategy, boxes that would overlap are pushed apart before the diagram is drawn; pinned nodes are never moved, so an overlap you placed yourself stays yours.

#### Sequence diagrams (`layout: "sequence"`)

When showing interactions over time between actors/services, use `layout: "sequence"`:
- `nodes` are the top participants in left-to-right order (auto-coloured in soft pastels if `color` is omitted, or assign `blue`/`violet`/`green`/`orange`/`teal`).
- `edges` are the chronological steps top-to-bottom:
  - A message arrow: `{ from: "agent", to: "mcp", label: "tools/call 请求", color: "violet", phase: "p2" }` (add `dashed: true` for responses/returns).
  - An inline spanning note pill: `{ from: "agent", to: "mcp", note: "调用工具: get_data()", color: "violet", phase: "p2" }` (spans cleanly across `from..to` lifelines and masks the dashed lines behind it).
  - A self-call: `{ from: "agent", to: "agent", label: "解析结果", phase: "p2" }`.
- `phases` wraps contiguous steps sharing `edge.phase` in an ultra-soft rounded background frame with a non-overlapping header strip at top-left: `phases: [{ id: "p1", label: "阶段1: 初始请求", color: "tintBlue" }, ...]`.

#### Entity-Relationship diagrams (`layout: "er"`)

When modeling database tables or domain entities, use `layout: "er"` (defaults to `direction: "LR"` for a balanced widescreen layout; pass `columns` for a grid):
- Each node is an entity card carrying `fields: [{ name, type?, key? }]` where `key` is `"PK"`, `"FK"`, or `"UK"`. Header bars auto-colour in soft pastels (or set `color: "blue" | "green" | "violet" | "orange" | "teal"`).
- Each edge carries `cardinality` (`"1:1"`, `"1:N"`, `"N:1"`, `"N:M"`, `"1:0..N"`, `"1:1..N"`, etc.) rendered with native Excalidraw crow's foot markers, plus an optional `label` (e.g. `"下单"`, `"包含"`) and `dashed: true` for optional/non-identifying relations. Self-referencing relations (`from === to`) loop cleanly on the right side of the card.

#### Cross-functional swimlane flowcharts (`layout: "swimlane"`)

When a process crosses roles or departments (e.g. Customer → Sales → Inventory → Payment), use `layout: "swimlane"` with `groups` defining the lanes in order:
- Default `direction: "LR"` stacks horizontal lanes top-to-bottom with role headers on the left; `direction: "TB"` places vertical lanes side-by-side with headers along the top.
- Cross-lane handoffs align on the same stage column while same-lane steps advance forward, and edges automatically route as obstacle-free orthogonal elbows (L-bends and inter-column/inter-lane gutter channels).
- Nodes without explicit `color` pick semantic defaults (`ellipse` → green start/end pill, `diamond` → yellow decision, `rect`/`round` → blue step), and branch labels `是`/`否` auto-tint green/orange.

#### State machine (`layout: "state"`), UML Class (`layout: "class"`), and Mindmap (`layout: "mindmap"`)

- **State machines (`layout: "state"`, default `LR`)**: use `shape: "start"` (solid dot) and `shape: "end"` (double bullseye ring), optional `description` on state cards for `entry / do / exit` actions. Bidirectional transitions (`A -> B` and `B -> A`) automatically bow to opposite sides with zero overlap.
- **UML Class diagrams (`layout: "class"`, default `TB`)**: give class nodes `stereotype`, `attributes`, and `methods`, and edges `relation` (`inheritance`, `implementation`, `composition`, `aggregation`, `dependency`, `association`). Base classes/interfaces automatically rank above subclasses.
- **Horizontal mindmaps (`layout: "mindmap"`)**: declare a tree of nodes/edges (first node or root at centre). With 4+ main branches it balances left & right; pass `direction: "LR"` to expand strictly rightward. Depth 3+ leaves render as lightweight underlined hand-drawn text.

#### Quadrant (`quadrant`), Gantt (`gantt`), Funnel (`funnel`), and Pyramid (`pyramid`)

- **Quadrant (`layout: "quadrant"`)**: pass `quadrants: [q1, q2, q3, q4]` (top-right, top-left, bottom-left, bottom-right), `xAxis: [low, high]`, `yAxis: [low, high]`, and nodes with normalised `x`/`y` in `0..1` (or `0..100`). Nearby pills automatically repel each other so labels never overlap.
- **Gantt (`layout: "gantt"`)**: give tasks `start` and `end` (YYYY-MM-DD dates or numeric offsets), optional `section` (or `groups`), `ticks`, `today`, and dependency `edges`. Tasks with `shape: "diamond"` or `start === end` render as golden milestone diamonds; narrow bars place labels cleanly to their right.
- **Funnel (`layout: "funnel"`) & Pyramid (`layout: "pyramid"`)**: list tiers in `nodes` from top to bottom; add `description` on any tier to draw a right-side metric/explanation callout with a dashed leader line.

A pasted Mermaid block belongs to `excalidraw_mermaid`, which natively converts all 8 major types: `flowchart`/`graph`, `sequenceDiagram`, `erDiagram`, `stateDiagram`/`stateDiagram-v2`, `classDiagram`, `mindmap`, `quadrantChart`, and `gantt`.

### Groups: layered bands (`TB`) and side-by-side columns (`LR`)

Architecture layers, swimlanes, and 3-column explainer cards (e.g. Problem → Workflow → Outcome) use `groups` instead of hand-placing boxes:

- **Vertical architecture layers (`direction: "TB"`, default):**
  ```js
  groups: [
    { id: "roles", label: "用户角色", color: "tintBlue", children: ["src", "biz", "analyst"] },
    { id: "access", label: "网络接入层", color: "tintOrange", children: ["gw", "lb", "ssl", "fw"] },
    { id: "ingest", label: "数据接入层", color: "tintGreen", columns: 4, children: ["c1", "c2", "c3", "c4"] }
  ]
  ```
- **Horizontal side-by-side columns (`direction: "LR"`):**
  ```js
  direction: "LR",
  title: "一键生成视频讲解图",
  subtitle: "过去的问题 -> 新工作流 -> 最终效果",
  groups: [
    { id: "problem", label: "过去的问题", color: "tintRed", children: ["p1", "p2", "p3", "p_goal"] },
    { id: "workflow", label: "现在的工作流", color: "tintYellow", children: ["w1", "w2", "w3", "w4"] },
    { id: "result", label: "得到的效果", color: "tintGreen", children: ["r1", "r2", "r3", "r_tag"] }
  ]
  ```

- Available soft pastel container tints: `tintRed`, `tintYellow`, `tintGreen`, `tintBlue`, `tintOrange`, `tintViolet`, `tintTeal`, `tintGray`.
- Each container draws a rounded, hand-drawn pastel frame behind its children with a **centered heading** at the top. In `TB` mode bands share the widest width; in `LR` mode columns share the tallest height and default to 1 vertical column of cards.
- **Harmonious child cards:** chips inside a group without an explicit `color` automatically get a clean near-white surface with **their container's matching colored border** (never stark black boxes). Set a chip's `color` (e.g. `blue`, `green`, `yellow`, `violet`) to highlight key steps, focal services, or a compact bottom takeaway pill (`fontSize: 16`).
- **Arrows on groups and inside columns:** an arrow `{ from: "problem", to: "workflow", label: "新方法" }` lands on the container's edge with generous breathing room; arrows between consecutive cards inside an `LR` column automatically expand vertical gap so labels stay legible.
- The container and its chips share one Excalidraw group, so dragging any part in the panel moves the whole container.
- **Nested sub-zones & side spanning bars:** give a child group `parent: "<parentId>"` for 2-level cloud/VPC architecture nesting (e.g. public/private/data subnets inside a VPC band), and `side: "right"` (or `"left"`) for a full-height cross-cutting sidebar (e.g. Observability / Security / IAM).

### Composition & Rules that keep diagrams readable

- **Whitespace marks importance.** The hero element gets the most empty space around it; a crowd of equal gaps tells the reader nothing is central.
- **Every relationship needs a line.** Two boxes side by side do not imply a connection; if A informs B, draw the arrow.
- **One flow direction.** `direction: "LR"` for a pipeline or a request path, `"TB"` for a process with stages. Do not alternate per section.
- **Animation is an export aid, not a canvas effect.** `animate: true` writes `customData.animate` so the file can be played and exported through excalidraw-animate. Do not promise the user that the panel itself will animate.
- **Large diagrams are built in passes.** Draw the spine first (`excalidraw_draw`), then add one section per `excalidraw_edit` with `addNodes`/`addEdges` and explicit coordinates, then wire cross-section arrows.
- **No retry loops.** End a retry branch in a node whose label states the action and its return: `{ id: "fmt_err", label: "提示：格式错误\n返回重试", color: "red" }`.
- **Diamonds are questions.** One short line, room to breathe.
- **Label the branches.** `是` / `否`, putting the error branch first when it needs attention.
- **Let the layout place things** unless the user asked for an arrangement or a section needs pinning.
- **One language.** Labels, edge labels and the title follow the user; ids stay short ASCII.
- **Images are placed, not positioned.** `excalidraw_add_images` equalises heights, keeps one gap, and anchors the block below what exists; use `layout: "grid"` with `columns` when one row would be wider than the canvas is tall, and raise `height` past 420 for screenshots with small text.


### Verification

Read the saved scene and check IDs, labels, connections and counts. If a panel or headless renderer and an image viewer are available, use `excalidraw_export` to inspect a PNG. Check clipping, spacing, arrow endpoints and label collisions. Correct problems by ID with `excalidraw_edit` and verify the affected area. When visual inspection is unavailable, hand off the editable document and state what remains unverified.

### Limits

- When no Excalidraw panel is open, `draw`/`mermaid`/`edit`/`add_images`/`generate_image` run immediately on the Host in pure Node.js, and `excalidraw_export` / `excalidraw_view_selection` fall back to headless Chrome (requiring a local Chrome/Chromium/Edge binary or `EXCALIDRAW_CHROME_PATH`).
- There is no syntax highlighting, monospace, dashed fill or gradient: evidence is plain text on a `gray` node.
- `excalidraw_mermaid` reads `flowchart`/`graph`, `sequenceDiagram`, `erDiagram`, `stateDiagram`/`stateDiagram-v2`, `classDiagram`, `mindmap`, `quadrantChart`, and `gantt` (not `pie` or `journey`).

---

The diagramming method here — visual argument, evidence artifacts, container discipline, the render-and-fix loop — is adapted from [coleam00/excalidraw-diagram-skill](https://github.com/coleam00/excalidraw-diagram-skill), re-expressed for this canvas and its `excalidraw_*` tools.
