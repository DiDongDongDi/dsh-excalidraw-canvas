# dsh-excalidraw-canvas

**English** · [中文](README.zh.md) · [npm](https://www.npmjs.com/package/dsh-excalidraw-canvas) · [Inspiration library](https://github.com/dake6767/dsh-image-gallery)

Work with your agent on one Excalidraw canvas in DeepSeek Harness (DSH), from system architecture to poster design.

| [Architecture and flowcharts](#architecture-and-flowcharts) | [Images and posters](#images-and-posters) |
| :---: | :---: |
| [<img src="docs/examples/checkout-en.excalidraw.png" width="440" alt="Store clients, order processing and fulfillment">](docs/examples/checkout-en.excalidraw.png) | [<img src="https://raw.githubusercontent.com/dake6767/dsh-image-gallery/main/images/nb3-running-depth.jpg" width="440" alt="Red running shoe overlapping the STRIDE headline">](https://raw.githubusercontent.com/dake6767/dsh-image-gallery/main/images/nb3-running-depth.jpg) |
| **Checkout architecture** · Move nodes and edit connections | **Running shoe poster** · Remix a reference and edit text |

## Install

In DSH, open **Plugins → Add plugin** and enter `dsh-excalidraw-canvas@latest`. If you have the DSH CLI installed, you can also run the following command.

```sh
dsh plugin --profile web add dsh-excalidraw-canvas@latest
```

For the desktop app, replace `web` with `desktop`. The npm package includes prebuilt bundles. Restart or reload if DSH prompts you to. Open **Sketch canvas** on the left, or click an `.excalidraw` file in the conversation or Files tree to draw alongside chat. If both views show the same file, choose **Edit here** to move editing to the other view.

<details>
<summary>DSH and Node.js compatibility</summary>

The plugin declares `engines.dsh` as `>=0.2.2-rc.5 <0.3.0`. [DSH's version check](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/boot/app-boot/src/plugin-compatibility.ts) includes prereleases. The plugin itself requires Node.js 20 or later. When running DSH from npm, also meet the host's Node.js requirement.

| DSH version | Node.js required by DSH | Plugin compatibility |
| --- | --- | --- |
| `0.2.2-rc.5` | `>=24.9.0` | Build and development baseline |
| `0.3.0-rc.1` | `^24.22.3` or `>=26.13.1` | Passes the version check. Tool registration and React 19 panel loading were tested in isolation. Full host testing is pending. |
| Stable `0.3.0` and later | — | Outside the declared range |

</details>

### Generate and edit images without a browser

DSH loads plugins per runtime profile. Install the plugin separately in `headless` for one-shot CLI tasks. For SDK or ACP clients, replace `headless` in the installation command with the profile in use (`sdk`, `sdk-minimal` or `acp`).

```sh
dsh plugin --profile headless add dsh-excalidraw-canvas@latest
dsh --profile headless "Use Nano Banana 3 to illustrate a seaside lighthouse and return the file path"
dsh --profile headless "Turn photos/lighthouse.png into a night scene and keep the composition"
```

Runtimes sharing a `DSH_HOME` can reuse saved canvas image settings. For a standalone host, set `EXCALIDRAW_IMAGE_PROVIDER`, `EXCALIDRAW_IMAGE_MODEL`, `EXCALIDRAW_IMAGE_BASE_URL` and `EXCALIDRAW_IMAGE_API_KEY` in its environment. Saved settings take precedence. The tool's `profile` argument selects a named image backend, such as your GPT Image configuration.

- **Generate** without specifying a canvas name. The plugin creates a background `.excalidraw` document and by default returns the original image path, canvas path and image element ID.
- **Edit** a workspace image, a DSH attachment or a saved image by canvas name and element ID. Relative paths refer to the workspace on the DSH host.
- **Live selection** requires an open panel. Rendering sketches and exporting whole canvases still require a browser. Generating and editing original images work without one.

### Use skills in DSH chat

Describe the task or select a skill explicitly.

| Task | Skill | Example |
| --- | --- | --- |
| Architecture, flowcharts and Mermaid | [`/excalidraw-diagrams`](skills/excalidraw-diagrams/SKILL.md) | `/excalidraw-diagrams Draw a flowchart for checkout, inventory reservation and shipping` |
| Image generation, editing, poster layers and GIFs | [`/excalidraw-design`](skills/excalidraw-design/SKILL.md) | `/excalidraw-design Use GPT Image 2.6 to make a looping GIF of the selected submarine` |

Without an open panel, supply a workspace image path or attach the source image.

## Architecture and flowcharts

Describe a system in DSH chat or paste Mermaid and ask the agent for editable nodes and connections. Drawing and exporting diagrams require no image backend.

Open **Inspiration library → Diagrams** for 23 offline templates, including nested architectures, swimlanes, UML classes, Gantt charts, funnels and testing pyramids. Filter by category, search labels or open **Details** to zoom in. Click **Insert diagram** to avoid existing content or drag to a specific spot. Edit the shapes, labels and connectors directly.

Each template includes a drawing prompt. Select **Copy prompt** or open **Details → Add to draft**. Replace the sample names, data and steps before sending it to DSH. The prompt asks for a new canvas by default.

### Draw a checkout architecture

> Create a canvas named checkout with three columns. Put Web, iOS and Android on the left. In the middle, connect Order API to Hold stock and then Save order. On the right, connect Queue to Pack order and then Notify buyer. Connect the three groups from left to right.

You can also [open the diagram above](docs/examples/checkout-en.excalidraw.png), download the original PNG and open its embedded Excalidraw scene in the plugin. Rename “Pack order” to “Store pickup” and ask the agent to add a pickup code step before notifying the buyer.

### Convert Mermaid to a flowchart

Send the following code to the agent and ask for an Excalidraw flowchart. Drag the decision node or double-click a branch label to edit it.

```mermaid
flowchart LR
  A[Submit order] --> B{In stock?}
  B -->|Yes| C[Hold stock]
  C --> D[Create order]
  B -->|No| E[Request restock]
```

<details>
<summary>See 15 layouts, grouping examples and eight Mermaid inputs</summary>

`excalidraw_draw` defaults to sketch lines, rounded cards and the bundled Excalifont and Xiaolai handwriting fonts. Use `style: "clean"` for straight lines and sans-serif labels. Set `fontSize` per node or add a diagram-wide `title` and `subtitle`.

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
(no license listed at the time of adaptation). Roadmap layout ideas come from
[axtonliu/axton-obsidian-visual-skills](https://github.com/axtonliu/axton-obsidian-visual-skills) (MIT).

#### Groups (layers, columns, nested zones & sidebars)

Use `groups` for architecture diagrams. Stack layers vertically with `direction: "TB"` or arrange columns with `"LR"`. Set `parent` to nest a group or `side` to span multiple layers with a sidebar. An edge can target a group ID or `group:<groupId>`.

```json
{ "groups": [
  { "id": "vpc", "label": "Production VPC", "color": "tintGray" },
  { "id": "priv", "label": "Private subnet", "color": "tintGreen", "parent": "vpc", "children": ["api", "worker"] },
  { "id": "obs", "label": "Observability and security", "color": "tintTeal", "side": "right", "children": ["prom", "elk"] }
] }
```

#### Mermaid input

The host reads these eight Mermaid inputs.

- `flowchart` / `graph` — shapes (`[]`, `()`, `(())`, `{}`, `[(db)]`), links (`-->`, `---`, `-.->`), and `|edge labels|`
- `sequenceDiagram` — `participant`/`actor`, `->>`/`-->>`/`->`, `Note over/left of/right of`, `rect`/`loop`/`alt`/`opt` phases
- `erDiagram` — entity attribute blocks (`type name PK/FK/UK`) and crow's foot links (`||--o{`, `||--|{`, `}|..|{`, etc.)
- `stateDiagram` / `stateDiagram-v2` — `[*]` start/end circles, state aliases, `: description` actions, transitions
- `classDiagram` — `class` blocks, `<<stereotype>>`, attributes/methods, `<|--`/`<|..`/`*--`/`o--`/`-->`/`..>`
- `mindmap` — indentation-based topic trees rendered as horizontal curved mindmaps
- `quadrantChart` — `title`, `x-axis`/`y-axis`, `quadrant-1..4`, and `[x, y]` data points
- `gantt` — `title`, `section`, `YYYY-MM-DD`, `Xd`/`Xw` durations, `after <id>`, `:done`/`:active`/`:crit`/`:milestone`

Unsupported types (such as `pie` or `journey`) are refused by name with a clear
error. The flowchart reader skips `subgraph` and `classDef`.

</details>

## Images and posters

### Start with the running shoe poster

Open **Inspiration library** in the upper right and search for `STRIDE`. Choose **Use** to load the prompt. Try changing the headline to `SPRINT`. Check **Include example image** to use the poster as a visual reference. The preview is a flat image. To edit its lettering directly, split it into layers first.

### Set up image generation

1. In plugin settings, configure **AI Image Backend** with Gemini, an OpenAI-compatible service, Volcengine Ark or a local command. You can choose separate defaults for generation and layer work. Layered SVG, masked edits, decomposition, segmentation and upscaling require a Gemini profile with the corresponding capability.
2. Open **AI image** at the bottom of the canvas. Enter a prompt and choose **Image**, **Editable text** or **Custom layers**. Select a model, aspect ratio and supported resolution. Paste a reference, drag one from Assets or select images on the canvas and click **Add selected images**.
3. Click **Generate** or press `Cmd/Ctrl + Enter`. The result lands on the canvas. You can pan while the job runs. Press `Esc` to collapse the panel and keep the draft until you leave the canvas.

Generation and edits send prompts and any references to the selected backend and may incur charges. Generating on the canvas leaves chat untouched. Enter credentials in settings. Profiles are stored in `$DSH_HOME/excalidraw-canvas/image-settings.json`.

**GPT Image** uses the OpenAI-compatible backend and defaults to `gpt-image-2.6-flare`. We tested text-to-image generation, transparent backgrounds and edits with one or more references through [12AI](https://doc.12ai.org/docs/api/gpt-image). To use 12AI, set the base URL to `https://cdn.12ai.org/v1` and enter your 12AI key. Tests for the direct OpenAI endpoint used mocked responses only.

**Animated GIF** is available in **AI image** with a GIF-enabled GPT Image 2.6 Flare or Sunburst profile. Choose **Animated GIF**, describe the motion and loop, and optionally add a still image as a reference. Adjust the frame count and delay to see the loop duration. The default is 9 frames at 200 ms each. GIF generation does not support transparent backgrounds.

The canvas shows the first frame by default. Hover to preview or click the GIF badge to keep playing. Click again to stop. Each canvas plays one GIF at a time. With reduced motion enabled, click the badge to play. Download a single unmodified GIF as the original file to keep the animation. Exporting the canvas to PNG produces a still image.

### Edit an existing image

| Goal | Canvas action |
| --- | --- |
| Change a price | Select a poster and choose **Split Layers → Edit text**. The model creates an editable copy beside the original. Double-click text or edit a field in **Layers** without another model call. **Check base** reveals leftover lettering. |
| Separate artwork | **Split Layers → Split assets** prepares a chat draft. Review and send the instructions. Drag to reorder layers, or hide and lock them in the frame inspector. |
| Recolor one area | Draw a loop or shape over the area. Select the image and the mark together, choose **Mask Inpaint** and describe the change. Inspect edges and surrounding details afterward. |
| Enlarge a picture | Choose **Upscale** and select 2K or 4K. The model may redraw details. Keep a copy for comparison. |

Only text recognized as text layers can be edited directly. Check wording, occlusion and placement. You can change approximate font matches in the inspector. A transparent background can still leave glass opaque. Try the [ticket with editable SVG text](https://github.com/dake6767/dsh-image-gallery/blob/main/vol-2.md#nb3-ticket). The original SVG download preserves the model output. Use **Canvas file** to keep your subsequent edits.

### Remodel a station in stages

Open **Inspiration library** in the upper right, click **Refresh inspiration library** and search for `第二辑`. Open the flower shop example and choose **View source** for the prompts and source images.

| 1. Empty station | 2. Add a workbench | 3. Add flowers |
| --- | --- | --- |
| ![Empty station](https://raw.githubusercontent.com/dake6767/dsh-image-gallery/main/images/nb3-station.jpg) | ![Workbench under the clock](https://raw.githubusercontent.com/dake6767/dsh-image-gallery/main/images/nb3-station-counter.jpg) | ![Flowers by the column](https://raw.githubusercontent.com/dake6767/dsh-image-gallery/main/images/nb3-station-florist.jpg) |

Each edit in [this Nano Banana 3 example](https://github.com/dake6767/dsh-image-gallery/blob/main/vol-2.md#nb3-station-florist) uses the previous result as its only reference. To try the final step, drag the second image into **AI image** and use the third prompt. Compare the clock, window frames and floor tiles across all three views.

<details>
<summary>Inspiration library sources, offline examples and custom indexes</summary>

Bookmark examples, copy prompts or drag images to the canvas or a chat draft. Model labels leave your backend settings unchanged.

The [DSH inspiration library](https://github.com/dake6767/dsh-image-gallery) updates independently. The first visit each day checks for updates. The coffee poster, mountain train and tea sticker ship offline. Other images download on demand and stay cached locally. Community examples come from [awesome-gpt-image-2](https://github.com/freestylefly/awesome-gpt-image-2) ([license](assets/gallery/LICENSE)). Check third-party permissions with the original creators. Teams can add [custom indexes](docs/GALLERY.md).

</details>

## Working on the canvas

### Edit and collaborate

Edits save automatically. Use **Send selection to the conversation** to attach a selection to a draft for review. Pan with the minimap or fit the whole drawing in the viewport. Press `Shift+Alt+D` to toggle the canvas theme without changing exported colors.

### Reuse assets

**Assets** collects generated, edited and imported images automatically. Select a drawing and choose **Save to assets** to reuse editable elements. You can also drop files directly into the library. Download an asset, drag it onto a canvas or add it to a chat draft. Open the canvas in the conversation sidebar to see both drop targets together.

**Assets → Diagrams** keeps the latest recognized diagram per canvas. It recognizes connected shapes or multiple labeled nodes. Search by node text or save a selection as a separate copy. Download editable `.excalidraw` files or PNGs. Chat receives a PNG preview.

The library stores independent copies under `$DSH_HOME/excalidraw-canvas/libraries`, separated by workspace path. This uses extra disk space. Removing an image from the canvas leaves the library copy available. Deleting a library item leaves existing canvas placements intact.

### Export and backup

Open **Export** to preview a selection or the whole canvas. Download the result or save it next to the document.

| Content | Default behavior |
| --- | --- |
| Single unmodified image | Keeps the original file and resolution, even after resizing on the canvas. Image-only exports have no extra padding. |
| Flowchart or architecture diagram | 2× with 24 canvas units of padding. |
| Single frame | Crops the composite to the frame. The largest visible image by canvas area sets the pixel density. You can switch to **Layer ZIP**. |
| Multiple images or frames | Exports individual files in a ZIP. The **Actions** shortcut for a multilayer frame numbers layers from front to back and includes hidden layers. |
| Editable document | **Export → Canvas file** downloads the entire scene as a self-contained `.excalidraw`, `.excalidraw.png` or `.excalidraw.svg`. |

**Back up the hidden `.excalidraw-assets/` directory alongside your drawings.** By default, the plugin stores pictures and layered source files there. Copying the workspace's `.excalidraw` file alone can leave images behind. Use **Canvas file** for sharing.

In **Canvas Storage & Optimization**, you can switch to single-file inline storage or keep external originals and display lighter WebP copies. Handwriting fonts ship with the plugin. Poster fonts load from a CDN on demand by default. Choose **Local fonts only** to disable that request.

## Developer reference

<details>
<summary>Eight agent tools and background execution</summary>

| Tool | Purpose |
| --- | --- |
| `excalidraw_read` | Discover canvases, recent panels and configured image models. Supply a canvas name to inspect elements and connections |
| `excalidraw_draw` | Draw a diagram from nodes, edges and groups |
| `excalidraw_mermaid` | Convert eight Mermaid diagram types into editable elements |
| `excalidraw_edit` | Add, delete, rename, move, recolor or reroute elements |
| `excalidraw_add_images` | Place workspace files or attachments in rows, grids or layers |
| `excalidraw_view_selection` | Capture a selection snapshot. Supply element or frame IDs when the panel is closed. |
| `excalidraw_generate_image` | Generate, edit, layer, segment or upscale images |
| `excalidraw_export` | Export the entire canvas as PNG or SVG, optionally embedding the editable scene |

With the panel open, agent edits go through the live editor. With it closed, the host can read and write the document directly. Background exports and selection rendering need local Chrome, Chromium or Edge. Set `EXCALIDRAW_CHROME_PATH` to choose the executable. Concurrent edits use an element-level three-way merge. The panel prompts you when it cannot resolve a conflict.

`excalidraw_generate_image` uses `single` for generation and redraws by default. Use `svg_layering` for editable text, `decompose` for 3–6 full-canvas layers, or `segment` to extract individual subjects. Choose `inpaint` for masked edits and `upscale` for enlargement. Request a transparent background with `transparent: true` on supported models.

</details>

<details>
<summary>Configuration, builds and tests</summary>

The default canvas directory is `excalidraw/` in the workspace. Override settings for the `excalidraw-canvas` plugin in your profile's `cordis.patch.yml`.

| Field | Default | Purpose |
| --- | --- | --- |
| `directory` | `excalidraw` | Canvas directory relative to the workspace |
| `openOnDraw` | `true` | Open the canvas after the agent draws |
| `applyTimeoutMs` | `20000` | Milliseconds to wait for the panel to apply an operation |
| `exportTimeoutMs` | `20000` | Milliseconds to wait for the panel to export |
| `imageConcurrency` | `3` | Maximum concurrent batch image requests, from 1 to 6 |

For development, run these commands from the repository root. Rebuild `lib/client.js` after changing the client. The full checks need Chrome or Chromium.

```sh
npm ci
npm run build
npm run check
npm pack --dry-run
```

Choose one of these installation sources for development. To uninstall, run `dsh plugin --profile web remove dsh-excalidraw-canvas`.

```sh
dsh plugin --profile web add /path/to/dsh-excalidraw-canvas
dsh plugin --profile web add github:dake6767/dsh-excalidraw-canvas
```

</details>

[Plugin details](docs/DETAIL.md) · [Inspiration library index guide](docs/GALLERY.md) · [MIT license](LICENSE)
