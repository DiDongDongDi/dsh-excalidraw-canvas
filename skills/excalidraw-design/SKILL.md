---
name: excalidraw-design
description: Design posters, editable Layered SVG graphics, illustrations, visual assets, sketch-to-image redraws, Hard Mask Inpainting, 2K/4K Image Upscale, multi-layer RGBA depth compositions (segmentation, decomposition, matting), and editable Excalidraw/Mermaid diagrams directly on the DSH Excalidraw canvas with the excalidraw_* tools.
whenToUse: The user asks to design or create a poster, editable-text poster, Layered SVG, banner, promo visual, illustration, moodboard, sketch redraw, pixel-locked mask inpaint, or 2K/4K upscale; to split an image into layers, 分层, 拆层, 抠图, 抠出主体, 转可编辑图层, 局部遮罩重绘, 高清放大, make a parallax/depth stack, segment a subject, or fix a layer stack that does not line up; or to draw, sketch, diagram, or update a flow, architecture, sequence, ER, swimlane, state, class, mindmap, quadrant, gantt, funnel, pyramid, or Mermaid diagram in the Excalidraw canvas panel.
user-invocable: true
---

# Designing & Diagramming on the Excalidraw Canvas

Use this skill for **both** visual design (posters, illustrations, AI redraws, multi-layer RGBA compositions) and structured editable diagrams (architecture, flowcharts, ER, swimlanes, sequence, Mermaid) inside the DSH Excalidraw canvas panel.

Pick the right authoring mode first:

- **Editable-text posters / cards / infographics (Layered SVG)**: when the user wants a poster, banner, promo card, or infographic whose **text can be double-clicked and edited directly on the Canvas** (e.g. "做一张文字可编辑的双十二海报", "把这张海报转成分层 SVG"), call `excalidraw_generate_image` with `mode: "svg_layering"` (optional `includePreview: true`). It outputs a hybrid **Layer Frame** containing native editable Excalidraw `text` elements, z-order `<svg>` vector slices preserving `<defs>`, raster plates, and a downloadable raw `.svg`.
- **Visual design / illustrations / photo-style assets**: craft a concrete visual prompt and call `excalidraw_generate_image` (`mode: "single"`, add `transparent: true` for native RGBA transparent backgrounds).
- **Hard Mask Inpainting, 2K/4K Upscale & multi-layer RGBA decomposition**: inspect selections with `excalidraw_view_selection`, then pick `mode: "inpaint"` (with `reference` + binary `mask` for pixel-locked local edits), `mode: "upscale"` (`imageSize: "2K" | "4K"`), `mode: "segment"` (foreground object segmentation), or `mode: "decompose"` (3–6 registered layers).
- **Structured diagrams & technical charts**: use `excalidraw_draw` (14 native layouts + nested `groups`) or `excalidraw_mermaid` (8 Mermaid diagram families), then verify visually via `excalidraw_export` + `read_image`.

## The eight tools

| Tool | Use it for |
|---|---|
| `excalidraw_generate_image` | Generate posters, illustrations, sketch-to-image redraws, or multi-layer RGBA depth planes via the configured Image Backend and place them directly onto the canvas (with optional Layer Frames, composite preview, and `exportDir`) |
| `excalidraw_view_selection` | Capture a fresh Selection Snapshot (PNG + element & Image Provenance digest) of whatever the user selected on the canvas |
| `excalidraw_draw` | A new editable diagram, or a full redraw (`mode: replace`) / addition (`mode: merge`); `groups` draws labelled bands/columns for architectures and swimlanes |
| `excalidraw_mermaid` | A pasted Mermaid `flowchart`/`graph`, `sequenceDiagram`, `erDiagram`, `stateDiagram`, `classDiagram`, `mindmap`, `quadrantChart`, or `gantt` — converted straight into hand-drawn Excalidraw |
| `excalidraw_read` | Inspect current nodes, ids, labels, arrows, frames, and images before editing |
| `excalidraw_edit` | Rename, move, resize, recolor, delete, add nodes/arrows, set `fontSize`, or `reroute: true` after a resize. An added arrow may name an element already on the canvas; it binds to that shape's real edge |
| `excalidraw_add_images` | Place existing local images, screenshots, or conversation attachments onto the canvas (`row`, `grid`, `frames`, `stack`, `beside`, `replace`, `provenance`) |
| `excalidraw_export` | Render PNG or SVG beside the canvas document for sharing or visual self-checking |

---

## Visual Design, Posters, Redraw & Depth Layers

### 1. Posters, banners, and illustrations (`excalidraw_generate_image`)

When the user asks for a poster, campaign visual, illustration, or creative artwork (e.g. `/excalidraw-design 一张双十二的促销海报`):

1. **Choose the right aspect ratio** before calling `excalidraw_generate_image`:
   - Vertical mobile/social poster: `aspectRatio: "3:4"` or `"9:16"`
   - Square social card / icon: `"1:1"`
   - Desktop banner / slide / hero visual: `"16:9"` or `"4:3"`
2. **Write a production-grade visual prompt** instead of repeating the user's one-line request verbatim:
   - **Composition & focal subject**: clear foreground/midground/background layout, hero visual subject, clean negative space for typography.
   - **Copy & typography hierarchy** (when the poster carries headlines): specify exact headline, subheadline, date/promo badge, and CTA text in the user's language, with legible bold display typography and strong foreground-background contrast.
   - **Style, lighting & palette**: concrete art direction (e.g. 3D festive retail render, Swiss editorial poster, risograph, flat vector, cinematic lighting) and cohesive color palette.
3. **Place onto the canvas**:
   - Call `excalidraw_generate_image` with `prompt`, `aspectRatio`, and `canvas` (or default active canvas).
   - Every placed image records **Image Provenance** in `customData.dshImage`.
   - If the user asks for multiple variations or a poster series, pass `items: [...]` with `placement: "row"` or `"grid"`.
4. **Multi-Backend Profiles & Two-Role Routing**:
   - Users can configure multiple **Backend Profiles** (e.g. Volcengine Ark / Doubao Seedream `ark` or OpenAI `gpt-image-1` for primary aesthetics, alongside Gemini Nano Banana 3 for layering and native RGBA transparency) and bind separate defaults to the `generate` and `layering` **Backend Roles**.
   - **Default automatic routing**: omit `profile` on `excalidraw_generate_image` to let the Host route ordinary artwork & general redraws to `roles.generate` and transparent RGBA / `svg_layering` / `decompose` / `segment` / `inpaint` / `upscale` to `roles.layering` (with automatic Gemini fallback when unpinned).
   - **Aesthetic-to-layering pipeline**: for high-aesthetic editable posters, first generate the hero artwork with `mode: "single"` (uses `roles.generate`, e.g. Seedream), then clean/segment or convert it via `mode: "segment"` / `mode: "svg_layering"` (automatically switches to `roles.layering`, e.g. Banana 3).
   - **Explicit profile requests**: when the user asks for a specific provider or model (e.g. "用 Seedream 再出一版" / "用 Banana 3 重绘"), call `excalidraw_read()` (no `name`) to inspect configured profile names and pass `profile: "<name>"` explicitly.
5. **Soft-bridging when no Image Backend is configured**:
   - If `excalidraw_generate_image` reports no configured Image Backend, check whether another image-generation tool or MCP server is available in your DSH toolset; call it to generate the image, then embed the output onto the canvas with `excalidraw_add_images`.

### 2. Inspecting & redrawing a selection (`excalidraw_view_selection` → `excalidraw_generate_image`)

- Call `excalidraw_view_selection` first to see what the user drew, annotated, or selected (returns a PNG snapshot + element/provenance metadata; when the panel is closed, pass explicit `elementIds` or `frameId`).
- Call `excalidraw_generate_image` with `reference: "selection"` (or `{ elementId }` for one Canvas element, `{ elementIds: [...] }` for a whole hand-drawn sketch, `{ path }`, or `{ attachmentId }`), and set `anchor: "right"` / `"beside"` (to compare side by side) or `anchor: "replace"` (to swap in place).
- **A sketch is usually several strokes.** `"selection"` only works while the user actually has it selected; `{ elementId }` sends one element as one reference image. When the drawing you must follow is made of several shapes/strokes, pass them together as `{ elementIds: ["<circle>", "<wave>"] }` so they render as ONE combined reference image that keeps the composition, and the result lands beside them for comparison.

### 3. Picking `mode` on `excalidraw_generate_image` (all 6 modes)

Six modes exist, and picking the wrong one is the single most common way this task fails. Read the table before calling.

| `mode` | What the model does | Use it when | Failure if misused |
|---|---|---|---|
| `single` (default) | one image per call, re-imagined (passes native `background: "transparent"` when `transparent: true`) | standalone illustrations, photos, icon assets, general sketch redraws, **the opaque background plate** | layers generated this way each re-compose, so they never stack back |
| `svg_layering` | **one** Nano Banana 3 `SVG_LAYERING` request returning structured `image/svg+xml` (+ optional preview PNG), parsed into a hybrid **Layer Frame** with native editable Excalidraw `text`, z-order vector `<svg>` slices, and downloadable raw `.svg` | posters, promo cards, covers, infographics, or converting an existing poster into editable text + layers ("做一张文字可编辑的双十二海报", "转可编辑图层") | don't use for pure real-world photography with no graphic/text structure — use `segment` or `decompose` instead |
| `inpaint` | pixel-locked **Hard Mask Inpainting** (`base_image` + binary white=edit / black=preserve `mask` PNG) | surgical local edits where pixels outside the brush/shape mask must stay 100% untouched | fails without a matching binary `mask`; for whole-frame restyling use `single` with `reference` |
| `upscale` | direct **2K / 4K Image Upscale** preserving exact composition and leaving the original asset untouched | enlarging an existing Canvas image ("放大到 4K", "高清放大") | requires a `reference` image and a Gemini Nano Banana 3 backend |
| `decompose` | **one** request, 3–6 full-canvas layers, plate + transparent foregrounds | the scene has clean, separable objects (product shots, posters, illustrations) and you want the model to *invent* what is occluded | foreground layers come back moved/rescaled: measured on a cafe photo the table was rotated and 1.45x too tall, so the composite no longer matched the source |
| `segment` | **extracts the original pixels** of one object per call, at its original canvas position | any real photo where the stack must line up exactly — people, foliage, glass, furniture | — (this is the reliable one for foreground objects) |

**The verified recipe for a faithful depth stack:**

1. **Plate first, one call:** `mode: "single"` (or omit `mode`), `reference: { elementId }`, `transparent: false`, and a prompt that asks for the same scene with every foreground subject removed and the occluded areas inpainted. Everything else is stacked on top of this, so it must be opaque and full-canvas.
2. **Then one `segment` call per foreground object**, far to near:
   ```jsonc
   {
     "mode": "segment",
     "reference": { "elementId": "image-abc123" },
     "aspectRatio": "1:1",
     "exportDir": "excalidraw/canvas-3-layers/segment",
     "items": [
       { "layerId": "L2", "role": "midground",  "description": "the large tree with its canopy and the lamp post behind the table" },
       { "layerId": "L3", "role": "subject",    "description": "the seated woman in the linen shirt holding the iced coffee" },
       { "layerId": "L4", "role": "foreground", "description": "the wooden table with the open book, the water glass and the small saucer" }
     ]
   }
   ```
   `description` is a noun phrase naming the object, not an instruction — the plugin wraps it in the model's own segmentation wording (`original canvas position, scale, lighting, and edge detail`), which is what keeps the cutout registered. Do not add `thinkingLevel`/`imageSize` for segmentation; it ignores them.
3. **When `decompose` is the right call**, use it only if you need everything in one request and the scene is separable:
   `mode: "decompose"`, `items` one entry per layer with index 0 the plate, `placement: "frames"`, `includeOriginal: true`, `includeComposite: true`, optional `exportDir`.
   - It is **3–6 layers**; fewer is rejected, and the response arrives already in z order (layer 1 = the plate).
   - `thinkingLevel` (`minimal`/`low`/`medium`/`high`, default `high`) and `imageSize` (`1K`/`2K`/`4K`) apply here only.
   - The request must **not** set a transparent background: that would erase the plate. The plugin handles this.
   - Pass the source `aspectRatio`; the docs are explicit that a mismatched ratio is a drift source.
   - It is a minutes-long request and the Host budgets 300 s or more.
4. **Never send one `decompose`-style request per layer** (`items` without a mode). That is exactly the pattern that produced oversized, re-centred subjects.
5. **Keep the placed payload small.** 2K layers are ~9 MB each; four of them (about 36 MB embedded in the scene) make the open panel refuse the placement. The tool then reports the refused MB and where the files were exported — place those from disk with `excalidraw_add_images` (or re-run with the model default size) instead of regenerating. Reserve 2K/4K for `exportDir`.
6. **429/503 handling:** the per-item paths cap concurrency at 3 and fail fast. Never retry in a blind loop; keep the layers that already landed and resume only the reported failures.

**Verifying a stack instead of guessing.** "The layering looks wrong" is almost never a draw-order bug — check in this order:

1. **Draw order** — a composite frame's children are painted in element-array order, so the last child wins. `excalidraw_read` shows the frame and its children; the top layer must be last.
2. **Geometry** — measure the layer's own opaque extent instead of trusting the eye:
   ```python
   alpha = image.getchannel("A"); mask = alpha > 128
   rows = mask.mean(axis=1) > 0.01; cols = mask.mean(axis=0) > 0.01
   ```
   On the cafe photo L4's table covered y 41–96% of the frame while the source table only occupied y 62–100%: the very thing that looks like "the table jumped in front of the person" was a 1.45x scale plus a 21% upward shift.
3. **Alpha sanity** — a real cutout is mostly transparent (`0.0%` clear means it is still an opaque plate in disguise); a layer that is 100% opaque is not a cutout at all.
4. **Only then** suspect the plugin: composite the layers yourself with the alpha channel (`Image.alpha_composite` in stack order) and compare against the reference. That comparison is the ground truth.

**Prompt anti-patterns** (all of them were observed in a failed run):

- `"只画 X"` — reads as "give me a standalone picture of X", so the model re-composes it. Ask for extraction of the original pixels instead.
- `"保持原图的尺寸、位置、透视"` without anchors — there is nothing to obey; state positions as percentages of the frame if you must anchor, or use `segment` and get it for free.
- Lists of `"不要包含 A、B、C"` — the docs recommend semantic *positive* descriptions ("a clean plate with the foreground removed") over negative ones.
- Beauty words (`自然写实`, `透亮质感`, `浅景深对比`) — they invite a redraw rather than a cutout.

### 4. 3D Spatial Editable Posters (`banana3-3d-poster` text-behind-subject recipe on Canvas)

Direct one-shot `svg_layering` works well for graphic/illustrated posters, **but on real photographs with 3D text-behind-subject occlusion** (e.g., a Golden Gate Bridge tower, portrait, or product standing in front of big display text), one-shot image-to-SVG often bakes text pixels into the foreground layer. For **commercial-grade, zero-drift, real-time-draggable 3D editable posters** directly inside ONE Excalidraw Layer Frame, follow this verified 3-step recipe adapted from `banana3-3d-poster`:

1. **Inspect & plan 5-dimension commercial typography**:
   - **Copy Content**: preserve the original poster's exact Chinese/English copy (when decomposing an existing poster) OR write restrained selling-point bilingual Chinese-English copy (when designing from a raw photo/product shot).
   - **Font Slot Pairing**: pick 2–3 complementary Excalidraw slots (`7` Bold Display / Smiley Sans CJK for hero headlines, `9` Editorial Serif / Source Han Serif CJK for luxury titles, `6` Clean Sans for subtitles, `3` Mono for specs).
   - **Readability-First Layout**: position the headline cleanly behind the subject (20%–35% gentle overlap or skyline headroom) so letters remain instantly legible at a glance.
   - **Palette Harmony**: sample text hex colors from the image's natural highlights (champagne gold, warm ivory, frost white, obsidian).
   - **Explicit Z-Layer Sandwich**: assign numeric `z` values so text sits **between** the background plate and the foreground occluding subject (`L1 z=10` → `Back Headline z=20` → `L3 Foreground RGBA z=30` → optional `Front Spec/CTA z=40`).
2. **Generate pixel-locked raster plates (ZERO text baked into images!)**:
   - **L1 (Opaque Clean Background Plate)**: call `excalidraw_generate_image` with `mode: "single"`, `reference: { elementId }`, `transparent: false`, matching source `aspectRatio`, asking for the exact same photograph with ALL text cleanly removed and inpainted.
   - **L3 (Foreground Occluding Subject)**: call `excalidraw_generate_image` with `mode: "segment"`, `reference: { elementId }`, matching source `aspectRatio`, describing **ONLY** the occluding foreground subject (e.g. `"ONLY the red Golden Gate Bridge tower and suspension cables, with ALL sky, water, and text completely removed"`) so it lands at its **exact original pixel coordinates and scale** with 100% transparent RGBA alpha and zero baked text.
3. **Assemble ONE hybrid Layer Frame with `excalidraw_add_images(layout: "layered_frame")`**:
   ```jsonc
   {
     "name": "my-canvas",
     "layout": "layered_frame",
     "compositeLabel": "金门大桥 · 3D 可编辑海报",
     "anchor": "beside",
     "targetId": "image-orig",
     "images": [
       { "elementId": "image-l1-plate", "z": 10, "provenance": { "layerId": "L1", "role": "background", "z": 10 } },
       { "elementId": "image-l3-bridge", "z": 30, "provenance": { "layerId": "L3", "role": "foreground", "z": 30 } }
     ],
     "texts": [
       { "layerId": "L2-Title", "text": "金门大桥", "z": 20, "xRatio": 0.5, "yRatio": 0.08, "fontSize": 88, "fontFamily": 7, "textAlign": "center", "color": "#f5e6cc" },
       { "layerId": "L2-Sub", "text": "GOLDEN GATE BRIDGE", "z": 21, "xRatio": 0.68, "yRatio": 0.25, "fontSize": 18, "fontFamily": 6, "textAlign": "center", "color": "#e8dcc8" }
     ]
   }
   ```
   The user can now **double-click and drag `"金门大桥"` in real time behind the red bridge tower** and toggle/reorder every layer inside the Frame Layers panel!

---

## Structured Diagramming with Excalidraw

The generator owns geometry: you describe nodes and arrows, it ranks them, sizes boxes from their labels, and attaches every arrow to a shape edge. You own the meaning — which shape each idea deserves, what the reader actually needs to see, and whether the picture survives being looked at.

### A diagram argues; it does not display

Two tests decide whether the picture is worth drawing at all:

- **Isomorphism**: cover the text. Does the structure alone carry the idea? Five identical boxes joined by five identical arrows do not; a fan-out into three consumers, one of which loops back as a terminal "retry" node, does.
- **Teaching**: could someone learn a concrete thing from it — a real event name, an actual payload shape, the order things happen in — or does it only name the boxes?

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
  ```json
  groups: [
    { id: "roles", label: "用户角色", color: "tintBlue", children: ["src", "biz", "analyst"] },
    { id: "access", label: "网络接入层", color: "tintOrange", children: ["gw", "lb", "ssl", "fw"] },
    { id: "ingest", label: "数据接入层", color: "tintGreen", columns: 4, children: ["c1", "c2", "c3", "c4"] }
  ]
  ```
- **Horizontal side-by-side columns (`direction: "LR"`):**
  ```json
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

### Diagram visual verification loop

1. `excalidraw_read` when the canvas may already exist.
2. Decide the depth, and for technical work check the real names first.
3. Plan the shape per concept, then `excalidraw_draw` — keep the default hand-drawn style (omit `style` or pass `style: "handdrawn"`), include a clear `title` (and `subtitle` when helpful), and only pass `style: "clean"` if the user specifically asks for straight non-sketch lines.
4. `excalidraw_export` to PNG and `read_image` the file. **This is mandatory** for diagrams: JSON cannot show a cramped diamond, an arrow through a label, or a lopsided composition.
5. Audit what you see against the plan, then fix with `excalidraw_edit` by id (2–4 passes is normal).
6. Stop when the structure matches the plan, no text is clipped or overlapping, arrows land on the right element, and spacing is even. Leave the `.excalidraw` file in place — it is the deliverable.

### Limits

- When no Excalidraw panel is open, `draw`/`mermaid`/`edit`/`add_images`/`generate_image` run immediately on the Host in pure Node.js, and `excalidraw_export` / `excalidraw_view_selection` fall back to headless Chrome (requiring a local Chrome/Chromium/Edge binary or `EXCALIDRAW_CHROME_PATH`).
- There is no syntax highlighting, monospace, dashed fill or gradient: evidence is plain text on a `gray` node.
- `excalidraw_mermaid` reads `flowchart`/`graph`, `sequenceDiagram`, `erDiagram`, `stateDiagram`/`stateDiagram-v2`, `classDiagram`, `mindmap`, `quadrantChart`, and `gantt` (not `pie` or `journey`).

---

The diagramming method here — visual argument, evidence artifacts, container discipline, the render-and-fix loop — is adapted from [coleam00/excalidraw-diagram-skill](https://github.com/coleam00/excalidraw-diagram-skill), re-expressed for this canvas and its `excalidraw_*` tools.
