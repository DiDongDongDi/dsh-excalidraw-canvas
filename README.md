# dsh-excalidraw-canvas

[English](README.md) | [中文](README.zh.md)

Excalidraw in DeepSeek Harness, plus agent tools that read and edit the same
canvas you drag by hand. Its home is the **Sketch canvas** entry in the left
sidebar; a `.excalidraw` file — in the conversation, or in the right panel's
Files tree — opens the same drawing in the right sidebar. When both are open on
one document the second view is read-only until you press "Edit here".

```
you:  "draw a checkout architecture: web → auth → orders, orders → events → worker"
agent: excalidraw_draw(...)  →  the panel opens and draws it
you:  [pastes a mermaid flowchart]
agent: excalidraw_mermaid(...)  →  parsed on the Host, then drawn
you:  drag a box, retype a label                       → autosaved
agent: excalidraw_read("checkout")  →  sees your manual edit
agent: excalidraw_add_images([shot-1.png, shot-2.png])  →  a row, equal gaps
agent: excalidraw_edit(rename "auth" to "Auth service")
```

## Reference gallery

Open the gallery below the asset library to browse examples, bookmark cases or adapt a prompt in the image generation form. See the [source guide](docs/GALLERY.md) for custom indexes and Nano Banana 3 variants.

The [DSH image gallery](https://github.com/dake6767/dsh-image-gallery) updates independently. The coffee poster, mountain train and tea sticker are available offline. Other images are fetched on demand and cached locally.

Community content comes from [awesome-gpt-image-2](https://github.com/freestylefly/awesome-gpt-image-2) ([license](assets/gallery/LICENSE)). Check third-party permissions with the original authors.

## My assets

Open **Assets** below the built-in library in the upper right. Generated, edited and imported images are collected automatically. Use **Save to assets** on a selection to keep an editable diagram. Drop files onto the panel to add them without changing the drawing.

Drag an asset to a canvas or the chat input, or use its quick actions. Chat attachments stay in the draft. In the standalone canvas, **Add to chat** returns to the current conversation. Open the canvas in the conversation sidebar to see both drop targets at once.

The library keeps independent local copies under `$DSH_HOME/excalidraw-canvas/libraries`, separated by workspace path. This uses additional disk space. Removing the last canvas placement leaves the asset available. Deleting a library item leaves existing canvas copies intact.

## Export images and frames

Open **Export** to preview the selection or entire canvas. Save beside the document or download locally. Unedited images keep the original file by default. Image frames use the pixel density of the largest visible image. Choose canvas size or enter linked custom dimensions to resample. Multi-image and multi-frame selections default to a ZIP. The **Canvas file** tab exports the whole editable document.

The Actions panel still offers one-click downloads. A frame with multiple layers downloads as one ZIP in front-to-back order, including hidden layers. Bound labels stay with their shapes. The toolbar defaults to a composite for one frame and lets you switch to a layer ZIP.

## Install

Requires DeepSeek Harness **0.2.2-rc.5** (declared as `engines.dsh`) and Node
`>=20` to build from source. Nothing is fetched at runtime: the browser bundle is
prebuilt and React comes from the page's module table.

```sh
dsh plugin --profile web add dsh-excalidraw-canvas@latest
```

`0.6.0` is on npm and installs without a build step; the prebuilt browser bundle
ships inside the tarball. Installing straight from GitHub also works:

```sh
dsh plugin --profile web add github:dake6767/dsh-excalidraw-canvas
```

Substitute `--profile desktop` for the desktop app profile.

Then restart DSH and **hard-refresh the browser** (Cmd/Ctrl+Shift+R): the client
bundle id changed from the pre-rename build, so an open tab keeps the old one.

From inside DSH, **Plugins → Add plugin** (the `plugin_manager` tool's
`install_bundle`) accepts the same npm name or a path.

<details>
<summary><strong>Other install routes</strong></summary>

```sh
# Local checkout, live-linked; edit sources, then `npm run build` and re-enable
dsh plugin --profile web add /path/to/dsh-excalidraw-canvas

# A tarball built with `npm pack`
dsh plugin --profile web add ./dsh-excalidraw-canvas-0.6.0.tgz

# Straight from a repository
dsh plugin --profile web add github:you/dsh-excalidraw-canvas
```

`dsh plugin` forwards its arguments to pnpm inside the profile directory, so
`remove`, `update` and the rest work the same way:
`dsh plugin --profile web remove dsh-excalidraw-canvas`.

The bundle row lives in `cordis.patch.yml` (plugin id `excalidraw-canvas`); a
profile's own `cordis.patch.yml` can override its config, for example
`directory: plans` to keep canvases somewhere other than `excalidraw/`.

</details>

## What is in here

| Path | Role |
|---|---|
| `index.js` | Host half: canvas storage, operation queue, HTTP routes, six agent tools |
| `mermaid.js` | The Mermaid reader `excalidraw_mermaid` parses with (no DOM, no dependencies) |
| `src/client/` | Browser half: the panel, tab-type registration, scene building |
| `lib/client.js` | Built browser bundle (`scripts/build.mjs`) |
| `lib/host-runtime.js` | Vendored `defineTool` + config schema (`scripts/build-host.mjs`) |
| `lib/host-diagram.js` | Pure-Node diagram engine bundle for background execution when no panel is open |
| `src/host/` | Pure-Node Excalidraw v2 shim, embedded `.excalidraw.png`/`.excalidraw.svg` codec, guarded write, and headless Chrome exporter |
| `src/shared/` | Shared element-level three-way scene merge (`scene-merge.js`) |
| `test/` | Automated `node:test` unit & Host integration tests (`npm test`) |
| `assets/fonts/` | Excalidraw's handwriting fonts, served by the Host |
| `locale/`, `icon.svg`, `docs/DETAIL.md` | Plugin Manager metadata |
| `skills/excalidraw-design/SKILL.md` | Visual design & diagramming guide, registered as the `/excalidraw-design` skill |

## Build & Test

```sh
npm install
npm run build           # client bundle + host runtime + host diagram
npm test                # node:test suite (3-way merge, .excalidraw.png/.svg codec & Host e2e, theme preference)
npm run check           # run npm test + all 5 self-check scripts below
npm run check:hooks     # React hook dependency order check
npm run check:layout    # layout & geometry self-check (all 15 layouts + groups)
npm run check:selection # selection expansion self-check
npm run check:mermaid   # Mermaid parser self-check (8 diagram types)
npm run check:headless  # background Host draw/edit/mermaid/export self-check
```

Then install the directory from DSH: **Plugins → Add plugin**, or point
`plugin_manager install_bundle` at this directory. The bundle row lives in
`cordis.patch.yml`.

## Configuration

| Field | Default | Meaning |
|---|---|---|
| `directory` | `excalidraw` | Canvas folder inside the session's working directory |
| `openOnDraw` | `true` | Open the panel when the agent draws |
| `applyTimeoutMs` | `8000` | How long a tool call waits for the open panel to apply |
| `exportTimeoutMs` | `20000` | How long an export waits for the browser to render |

## How the two halves talk (and background execution)

When the Excalidraw panel is actively open on the target canvas (detected from
its 1s `/api/ops` heartbeat), the Host dispatches operations to the live editor
so manual edits and the undo stack stay intact.

When the panel is **closed** (or in CLI / subagent / background mode), the Host
does **not** stall or leave operations stuck in a queue:
- `excalidraw_draw`, `excalidraw_mermaid`, `excalidraw_edit`, and
  `excalidraw_add_images` run directly on the Host in pure Node.js (~10ms via
  `lib/host-diagram.js`) and write the valid `.excalidraw` v2 document
  atomically to disk, while still signalling the sidebar to open it if a
  browser is attached.
- `excalidraw_export` automatically falls back to local headless
  Chrome/Chromium (reusing the bundled `lib/client.js` and offline fonts;
  override the binary path with `EXCALIDRAW_CHROME_PATH`).

Canvas files can be ordinary `.excalidraw` JSON documents **or** self-contained editable images (`.excalidraw.png` / `.excalidraw.svg` with the scene embedded in Excalidraw's native PNG `tEXt` chunk / SVG `<metadata>`): they render directly in Markdown/READMEs and open back up for editing in excalidraw.com, VS Code, Obsidian, or this plugin. Concurrent edits between you and the agent auto-merge at the element level (only falling back to a conflict banner if unmergeable), and the canvas theme can be toggled independently (`system` / `light` / `dark`, shortcut `Shift+Alt+D`) without affecting exported images.

## Authoring conventions

A diagram has to argue, not label boxes: cover the text and the structure should
still carry the idea. `skills/excalidraw-design/SKILL.md` holds the method — the
isomorphism and teaching tests, when to reach for evidence instead of
placeholders, container discipline with typography doing the hierarchy, a
shape-meaning table, lines used as structure, and the mandatory
draw → export → `read_image` → fix loop. The Host registers it as a runtime
skill, so any agent drawing here gets it.

`excalidraw_draw` defaults to the authentic Excalidraw **hand-drawn style**
(`style: "handdrawn"` or omitted): sketch lines (`roughness: 1`), soft rounded
cards, warm pastel fills with harmonious coloured borders, centered `title` and
optional `subtitle`, and the bundled **Excalifont + Xiaolai** handwriting
typeface (so both Latin and CJK look hand-lettered). Pass `style: "clean"` when
you want crisp straight lines and sans-serif text. Nodes take `fontSize`, so a
hero label can be 30 and an annotation 14 without adding boxes.

`layout` chooses from **15 built-in strategies**:

| `layout` | Use it for | Highlights |
|---|---|---|
| `flow` (default) | processes, request paths | ranked layers, edge-attached arrows, outer back-edge lanes |
| `tree` | org charts, file trees, taxonomies | parent centred over children, tidy sibling rows |
| `radial` | radial concept maps | root at centre, children on concentric rings |
| `timeline` | linear milestones, releases | single reading-order axis |
| `matrix` | comparisons, 2×2/N-col grids | row-major grid sized by widest label (`columns`) |
| `sequence` | API/protocol interactions | top participants, vertical dashed lifelines, chronological coloured arrows, spanning `note` pills, `phases` frames |
| `er` | database schemas, data models | entity table cards (`fields` with `PK`/`FK`/`UK` badges & right-aligned types), native crow's foot `cardinality` |
| `swimlane` | cross-department workflows | contiguous role lanes (`groups`) with left/top headers, cross-lane stage alignment, obstacle-free orthogonal elbows |
| `state` | order/approval/task lifecycles | solid `start` dot, bullseye `end` ring, state `description` actions, non-overlapping bowed bidirectional arrows |
| `class` | UML class & interface designs | 3-compartment cards (`stereotype`/`attributes`/`methods`), native UML `relation` arrowheads |
| `mindmap` | topic breakdown, brainstorming | XMind-style horizontal curved branches (left/right balanced or `LR`), colour-coded by branch, underlined depth-3+ leaves |
| `quadrant` | priority & positioning matrices | 4 pastel quadrants (`quadrants`), X/Y axes (`xAxis`/`yAxis`), collision-repelled pills |
| `gantt` | release roadmaps, schedules | left section tracks, date/week ticks + dashed grid, task bars, milestone diamonds, `today` marker, dependency elbows |
| `funnel` / `pyramid` | conversion funnels, test pyramids | hand-drawn stacked trapezoids (or apex-to-base pyramid) with right-side `description` callouts |

Explicit `x`/`y` always win over automatic placement, and overlapping boxes are
pushed apart before the diagram is drawn.

The design method is adapted from the community skill
[coleam00/excalidraw-diagram-skill](https://github.com/coleam00/excalidraw-diagram-skill)
(re-expressed for these tools; that repository carries no license), and the
layout ideas for the roadmap come from
[axtonliu/axton-obsidian-visual-skills](https://github.com/axtonliu/axton-obsidian-visual-skills) (MIT).

## Groups (layers, columns, nested zones & sidebars)

`excalidraw_draw` takes `groups` for structured architecture and explainer
diagrams:
- **Vertical architecture layers (`direction: "TB"`, default)** or **side-by-side
  columns (`direction: "LR"`)**: pastel rounded containers with centered
  headings, equalised widths (`TB`) or heights (`LR`), and generous arrow gaps.
- **2-level nested sub-zones (`parent`)**: place dashed sub-zones inside a
  parent band (e.g. public/private/data subnets inside a VPC).
- **Full-height sidebars (`side: "left" | "right"`)**: span a cross-cutting
  column (e.g. Observability / Security / IAM) beside the main stack.
- **Harmonious child cards**: chips inside a group without an explicit `color`
  inherit a clean near-white surface with their container's matching coloured
  border; arrows can target `<groupId>` or `group:<groupId>`.

```json
groups: [
  { "id": "vpc", "label": "生产环境 VPC", "color": "tintGray" },
  { "id": "priv", "label": "私有子网", "color": "tintGreen", "parent": "vpc", "children": ["api", "worker"] },
  { "id": "obs", "label": "可观测 & 安全", "color": "tintTeal", "side": "right", "children": ["prom", "elk"] }
]
```

## Mermaid input

`excalidraw_mermaid` converts pasted Mermaid diagrams directly into hand-drawn
Excalidraw scenes on the Host, supporting **8 major Mermaid diagram types**:

- `flowchart` / `graph` — shapes (`[]`, `()`, `(())`, `{}`, `[(db)]`), links (`-->`, `---`, `-.->`), and `|edge labels|`
- `sequenceDiagram` — `participant`/`actor`, `->>>`/`-->>`/`->`, `Note over/left of/right of`, `rect`/`loop`/`alt`/`opt` phases
- `erDiagram` — entity attribute blocks (`type name PK/FK/UK`) and crow's foot links (`||--o{`, `||--|{`, `}|..|{`, etc.)
- `stateDiagram` / `stateDiagram-v2` — `[*]` start/end circles, state aliases, `: description` actions, transitions
- `classDiagram` — `class` blocks, `<<stereotype>>`, attributes/methods, `<|--`/`<|..`/`*--`/`o--`/`-->`/`..>`
- `mindmap` — indentation-based topic trees rendered as horizontal curved mindmaps
- `quadrantChart` — `title`, `x-axis`/`y-axis`, `quadrant-1..4`, and `[x, y]` data points
- `gantt` — `title`, `section`, `YYYY-MM-DD`, `Xd`/`Xw` durations, `after <id>`, `:done`/`:active`/`:crit`/`:milestone`

Unsupported types (such as `pie` or `journey`) are refused by name with a clear
error. No heavy Mermaid renderer is bundled (~3.4 MiB saved).

## AI images, Layered SVG, Hard Mask Inpainting & Upscale

The panel's AI entry point runs through a pluggable **Image Backend** (Gemini Nano Banana 3, an OpenAI-compatible
endpoint, or a local CLI), exposed as `excalidraw_generate_image` (and driven from both Canvas UI controls and `/excalidraw-design` natural language):

Open **AI image** at the bottom of the canvas. Enter a prompt and choose an output type, model, aspect ratio and, where supported, resolution. **Generate** or Cmd/Ctrl + Enter places the result on the canvas without sending a chat message. Esc collapses the panel and keeps the draft until you leave the canvas.

Select images on the canvas and choose **AI image** → **Add selected images**, drag images from your assets or the gallery, or paste images into the panel. **Use** in the gallery fills in a prompt. Check **Include example image** to add the example as a reference.

Select an image and choose **Split Layers**.

- **Edit text** runs the layering model and places a copy beside the original. Double-click a text layer or select its Frame and edit a field in the Layers panel. Local edits require no model calls. **Check base** previews the artwork without text layers, leaving the saved scene alone.
- **Split assets** prepares a chat draft for review. Expand **More options** to refine overlapping text in chat or define individual layers.

The inspector shows the family and weight requested by the SVG when available. The editor prefers a supported name, otherwise it approximates the style. You can change the font for one layer. The requested family may be inferred and weight may differ.

Check prices, units, substituted fonts and obscured text against the original. Outlined or baked-in text cannot be edited directly. Downloading the original SVG skips subsequent canvas edits. Save the canvas file to keep editing.

- **Layered SVG with editable text (`mode: "svg_layering"`):** calls Gemini Nano Banana 3 `SVG_LAYERING` ([Google](https://aistudio.google.com/docs/image-generation#svg-layering) uses `v1beta/interactions`, relays try `:generateContent` first) and parses the returned SVG in pure Node.js into a single hybrid **Layer Frame** — embedded `<image>` plates go to `.excalidraw-assets/`, adjacent non-text vector shapes are coalesced in z-order into transparent `<svg>` slices preserving `<defs>`, and each recognized `<text>`/`<tspan>` field becomes a native double-click-editable Excalidraw text element. The untouched raw `.svg` stays downloadable in one click from the Frame Layers panel header (for Figma/Illustrator). Optional on-demand segmented CJK web poster fonts (`Public CDN` / `Local` / `Custom CSS`) are configurable in official DSH Plugin Settings.
- **Hard Mask Inpainting (`mode: "inpaint"`):** draw brush strokes (`freedraw`) or shapes directly over any Canvas image, select them together (or select their Frame), and the Selection Capsule automatically switches to **Mask Inpaint** — closed/near-closed brush loops fill their interior automatically, rasterize into a pixel-locked binary PNG mask, and edit strictly inside the mask via `base_image` + `mask`.
- **2K / 4K Image Upscale (`mode: "upscale"`):** upsamples any selected Canvas image to `2K` or `4K` while keeping the original asset untouched in `.excalidraw-assets/`.
- **Native Transparent RGBA (`transparent: true`):** sends official `imageConfig.background = "transparent"` on Gemini Nano Banana 3 for reliable transparent foreground layers.
- **Layer Decomposition (`mode: "decompose"`) & Object Segmentation (`mode: "segment"`):** Gemini Nano Banana 3 returns 3–6 *registered* full-canvas layers from one request (`decompose`), or extracts individual foreground objects at their exact original position, scale, lighting, and edge detail (`segment`, the reliable choice for real photographs — measured on a cafe photo, `decompose` rotated and enlarged the table ~1.45×, while `segment` stacked back pixel-for-pixel). Faithful recipe: opaque plate first, then one `segment` call per foreground object. Keep default size for Canvas placement (2K layers are ~9 MB each) and reserve 2K/4K for `exportDir`.

## Limits

- Background `excalidraw_export` (when no browser panel is open) uses a local
  Chrome/Chromium/Edge binary if installed (or `EXCALIDRAW_CHROME_PATH`); all
  scene write/read/edit/Mermaid/image tools run in pure Node.js with no browser
  required.
- Diagram exports and `excalidraw_export` use 2x by default.
  Pass `scale: 1–4` for a different multiplier. A 1x PNG is one pixel per scene
  unit, which is why a hand drawing can look soft.
- Mermaid support is a lightweight Host reader covering the 8 diagram types
  above (not full Mermaid styling such as `classDef`, flowchart `subgraph`
  containers, `pie`, or `journey`).
- Conflicts are reported, not merged.
- The package ships Excalidraw's fonts (~16 MB, 209 Xiaolai shards for CJK handwriting): a 14.8 MB tarball buys offline rendering with no network call at draw time.
