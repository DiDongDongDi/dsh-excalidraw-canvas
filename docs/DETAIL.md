# Excalidraw canvas

You and your agent edit the same Excalidraw drawing in DeepSeek Harness.
When the same file is open in two views, use **Edit here** to switch the active editor.

## What it adds

- **Two ways to open a drawing.** The left sidebar opens a standalone canvas.
  File links in chat and the Files tree open the document in the right sidebar.
  The plugin registers a file viewer for `dsh-better-sidebar` as well.
- **Selection → conversation.** Add a selection to the conversation as a
  pending attachment. Review it before sending. You can also drag an image
  from **Assets** or the **Inspiration library** into the conversation.
- **Eight agent tools.** Inspect a document or selection with `excalidraw_read`
  and `excalidraw_view_selection`. Build diagrams with `excalidraw_draw`,
  `excalidraw_mermaid` and `excalidraw_edit`. Insert files with
  `excalidraw_add_images`, create artwork with `excalidraw_generate_image`
  and save the whole scene as an image with `excalidraw_export`.
- **Image design.** Configure an image backend in plugin settings. Open
  **AI image** to generate directly on the canvas or **Split Layers** to
  edit text or extract artwork. The inspiration library offers example prompts and
  references. Assets keeps reusable workspace copies.
- **Design exports.** The toolbar preserves unmodified single images by
  default. Download a frame as a composite or choose a layer ZIP, which
  includes hidden layers.
- **Canvas controls.** Fit the drawing, toggle fullscreen, or drag the viewport
  in the minimap. Minimap navigation leaves the undo history intact.
  The navigator draws on the approach in the Obsidian plugin
  `changxi4848/excalidraw-canvas-optimizer`.
- **Agent exports.** `excalidraw_export` writes a PNG or SVG beside the
  document. PNG output defaults to 2× and accepts a `scale` from 1 to 4.
- **Automatic layout.** The agent describes nodes and arrows; the browser sizes
  boxes from their labels (CJK-aware) and places them in ranked rows or columns,
  then lets Excalidraw bind and route the arrows.
- **Arrows meet the shape, not its centre.** Every endpoint is placed exactly on
  the rectangle, rounded-rectangle, ellipse, or diamond boundary, so a line never
  runs across the label it belongs to. `excalidraw_edit` with `reroute: true`
  applies the same geometry to a scene drawn earlier.
- **Loops are the exception.** A cycle edge leaves the shape towards whichever
  outer side it crosses least, runs down that lane, and turns back in, so it never
  cuts through a box; the ranking ignores it, so a retry arrow cannot drag its
  target to the bottom. The recommended modeling is still to end the branch in a
  node whose label states the action ("提示：格式错误 / 返回重试") — the shipped
  skill says so, and the tool description repeats the short version.
- **A shipped skill.** The Host half registers `excalidraw-design` as a bundled
  skill. Its entrypoint covers image profiles, reference selection and
  delivery. The package includes separate guides for layered posters and
  diagrams that agents can load on demand from the skill resource directory.
- **Two-way editing.** Manual edits autosave about half a second after you stop.
  An agent operation is applied to the live editor and saved the same way.

## Moving a shape moves its label

A container's label is a separate text element, so `excalidraw_edit` re-centres it
inside the new box whenever it moves or resizes the container. Without that the
text stays where the box used to be: the box looks empty and its label appears to
belong to the neighbour.

## Wiring what is already drawn

An `excalidraw_edit` edge whose endpoint is an existing element cannot ride the
layout of the nodes the same call adds: that element sits at scene coordinates
the layout never sees. `attachCrossEdges` builds those arrows from the real
geometry of both ends after the merge, records the binding on both elements (so
the editor keeps it attached) and skips an edge whose endpoint is not a shape.
Without it the arrow collapsed into the top-right corner of the canvas.

## Groups (bands, columns, nested zones & sidebars)

`groups` lays out structured architecture and explainer diagrams: vertical
bands (`direction: "TB"`, default) sharing the widest band's width, or
side-by-side equal-height columns (`direction: "LR"`). Each container carries a
centered heading and its chips inherit a near-white surface with their parent's
border accent unless overridden. Child groups with `parent` render as 2-level
nested dashed sub-zones inside their parent band, and groups with
`side: "left" | "right"` span the full height of the main stack. An edge may
name a group id (`<id>` or `group:<id>`) to land cleanly on the container edge.

## Layouts

`excalidraw_draw` and `excalidraw_mermaid` support 15 layout strategies:
`flow` (ranked layers), `tree` (tidy hierarchy), `radial` (concentric rings),
`timeline` (reading-order axis), `matrix` (grid with `columns`), `sequence`
(participants, dashed lifelines, chronological arrows, spanning `note` pills,
and `phases` frames), `er` (entity table cards with `PK`/`FK`/`UK` badges and
native crow's foot `cardinality`), `swimlane` (cross-functional role lanes with
stage alignment and obstacle-free orthogonal elbows), `state` (start/end circles,
state `description`, and bowed bidirectional arrows), `class` (3-compartment
UML cards and native UML arrowheads), `mindmap` (XMind-style horizontal curved
branches), `quadrant` (2×2 pastel axes with collision-repelled pills), `gantt`
(section tracks, ticks, task bars, milestone diamonds, `today` marker), and
`funnel` / `pyramid` (hand-drawn trapezoids with right-side callouts).

## Mermaid input

`mermaid.js` at the package root is a dependency-free Host reader for 8 Mermaid
diagram types: `flowchart`/`graph`, `sequenceDiagram`, `erDiagram`,
`stateDiagram`/`stateDiagram-v2`, `classDiagram`, `mindmap`, `quadrantChart`,
and `gantt`. Unsupported types (`pie`, `journey`) are refused by name.

## Animation

`animate: true` writes `customData.animate = { order, duration }`: the title is
order 1, each rank is a wave from 2, and the arrows land after the last rank. The
panel does not play it; it exists for excalidraw-animate. Bound label text
elements carry no order of their own — they appear with their container.

## Style and typography

`excalidraw_draw` defaults to the authentic Excalidraw hand-drawn style
(`style: "handdrawn"` or omitted): `roughness: 1`, rounded cards, warm pastel
tints, centered `title` + optional `subtitle`, and `fontFamily: 5`
(`Excalifont`, which automatically falls back to bundled `Xiaolai` for CJK
handwriting). Pass `style: "clean"` for `roughness: 0` crisp lines and
sans-serif text. Every node accepts `fontSize`, default 20; `excalidraw_edit`
preserves existing typeface and size on rename and supports `reroute: true`.

## Files

Documents live in `excalidraw/` inside the session's working directory — the
project folder DSH shows for that conversation — so a canvas belongs to the
project it describes. Change the folder with the `directory` config field.

```
excalidraw/
  checkout-architecture.excalidraw     the scene, a standard Excalidraw file
  checkout-architecture.png            only after excalidraw_export
```

By default, pictures and layered source files live in a sibling
`.excalidraw-assets/` directory. Keep that folder with the drawing when backing
up your workspace. For sharing, **Export → Canvas file** downloads an editable,
self-contained `.excalidraw`, `.excalidraw.png` or `.excalidraw.svg` file.

## How the two sides talk (and background execution)

When the browser panel is actively polling `/api/ops` for the target canvas,
the Host dispatches operations to the live Excalidraw editor so manual work and
undo history stay intact. When no panel is open on that canvas (or if the panel
closes mid-flight), the Host executes `draw`, `mermaid`, `edit`,
`add_images`, and `generate_image` immediately in pure Node.js (`lib/host-diagram.js`) and writes the
valid `.excalidraw` v2 file atomically to disk. For `excalidraw_export`, the
Host falls back to local headless Chrome/Chromium reusing `lib/client.js` and
the bundled offline fonts.

The plugin requires only the DSH `tools` service. HTTP routes and the design
skill attach when `webServer` and `skills` are available, respectively.
For a tool-only caller, omit `name` on `excalidraw_generate_image` to create a
unique document. On success, retain `canvasName`, `canvasPath` and each
`placed[].elementId`. Background writes with external assets also return
`placed[].path` for the original file. Paths are local to the serving workspace.
For an edit, pass the saved `name` and `reference: {elementId}`, or supply a
workspace file or an attachment directly. Live selections require a panel.

## Limits

- Background exports and selection snapshots need Chrome, Chromium or Edge.
  Set `EXCALIDRAW_CHROME_PATH` to select the executable. With the panel closed,
  supply explicit element or frame IDs for a snapshot.
- Paste Mermaid in the conversation and ask the agent to convert it. The
  built-in insert dialog has no Mermaid renderer.
- The editor attempts a three-way merge for concurrent changes. If it cannot
  resolve a conflict, the panel offers to reload or keep the current canvas.
