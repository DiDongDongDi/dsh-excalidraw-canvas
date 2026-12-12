---
name: excalidraw-diagrams
description: Draw and edit native Excalidraw architecture diagrams, flowcharts, sequence diagrams, mind maps and technical charts in DSH. Convert Mermaid to editable nodes and connectors.
whenToUse: 画架构图、流程图、时序图、思维导图、技术图表，转换 Mermaid，修改节点、分组、布局和连线。Use for structured diagrams that need editable shapes and relationships.
user-invocable: true
---

# Editable Excalidraw diagrams

Use the DSH canvas tools directly. Drawing editable nodes and connectors requires no image model. Follow the user's language for visible labels and keep IDs short and stable.

## Choose the operation

- **New diagram** — call `excalidraw_draw` with a canvas name, nodes and edges. Specify the relationships and let the layout place elements. Consult the [diagram guide](references/diagrams.md) for layout choices, groups, routing and visual checks.
- **Mermaid source** — pass the supplied source to `excalidraw_mermaid` as `mermaid`. Keep the original direction unless the user requests a change.
- **Existing diagram** — read `excalidraw_read({name})` for current IDs and connections. Verify a live selection with `excalidraw_view_selection({name})`. Use `excalidraw_edit` for targeted changes, such as `edits: [{id, label}]` to rename a node. Preserve unrelated edits.
- **Adding content** — both creation tools default to replacing the canvas. Use a fresh name for new work or `mode: "merge"` to extend a diagram. Place existing screenshots with `excalidraw_add_images`.

## Example

For “画一个从提交订单到锁定库存的流程图”, use `excalidraw_draw` on a new canvas.

```json
{"name":"order-flow","direction":"LR","nodes":[{"id":"order","label":"提交订单"},{"id":"stock","label":"锁定库存"}],"edges":[{"from":"order","to":"stock"}]}
```

## Verify and deliver

Check whether the operation was applied, queued or rejected. Confirm the saved nodes and connections with `excalidraw_read` when needed. Use `excalidraw_export` for a rendered preview or a requested file. Report the canvas name and any exported path. Only claim a visual check if the rendered result was inspected.
