---
name: excalidraw-design
description: Use DSH excalidraw_* tools to generate or edit images with Nano Banana 3 or GPT Image, animate looping GIFs, create editable posters and layers, or draw Excalidraw and Mermaid diagrams. Pass workspace image paths directly, without shell checks. Works with a canvas panel or headless.
whenToUse: 生图、改图、选中图片做循环 GIF、草图重绘、改海报文字、拆图层、抠图、局部重绘、高清放大、架构图、流程图。Use for image files, attachments, canvas selections, visual design and editable diagrams, including SDK and A2A requests.
user-invocable: true
---

# Excalidraw design

Use the registered tools directly. A request to design, generate or edit an image needs no browser. For advice, prompt writing or “先不用生图”, answer without making a model call. Use the user's language for copy and handoff.

## Choose the operation

| User intent | Tool and inputs |
|---|---|
| Generate an image, redraw a sketch, restyle a photo or make a GIF | `excalidraw_generate_image` in `single` mode (default). Include the source for edits. |
| Place a file or attachment on an existing canvas | `excalidraw_add_images`. Use `layout` for placement here and `placement` on generation calls. |
| Change existing editable text or a diagram node | `excalidraw_read({name})` then `excalidraw_edit` with `edits: [{id, label}]`. Preserve other elements. |
| Convert flat poster text to editable layers | `svg_layering`. Request separate text fields and verify the returned editable text count. |
| Extract objects at original positions / reconstruct a full stack | `segment` for cutouts, `decompose` for 3–6 reconstructed layers. See [layers](references/layers.md) for depth stacks and text behind subjects. |
| Local masked repair / higher resolution | `inpaint` with a matching binary PNG mask (white edits, black protects) / `upscale` with `imageSize` of 2K or 4K. Both need a reference. |
| Create an editable architecture diagram, flowchart or technical chart | `excalidraw_draw` for nodes and edges, `excalidraw_mermaid` for Mermaid input. See [diagrams](references/diagrams.md) for layouts, groups and verification. Both default to replace. Use a new name or merge when adding to existing work. |

## Resolve the source before spending a request

- **New artwork** — omit `name` to create a background document. Supply `name` to work on a specific canvas. Choose the requested aspect ratio. Specify subject, framing, light, exact supplied copy and space for typography. Preserve the user's facts and prices.
- **File or attachment** — pass `reference: {path: "photos/boat.png"}` relative to the DSH host workspace or `reference: {attachmentId: "sha256:…"}`. Copy the actual ID. For an explicit file path, pass it directly to the image tool. It validates the file and reads its dimensions, so skip shell probes. For several independent images, use an array of reference objects.
- **Saved image or follow-up** — reuse the returned `canvasName` as `name` and `reference: {elementId}` for the original bytes. Use the image element ID, distinct from a file ID or frame ID. If necessary, look it up with `excalidraw_read({name})`. Keep the source beside the result unless replacement is requested.
- **“选中的图”** — use the canvas named in context. If unknown, call `excalidraw_read({})`. A recently active panel is a candidate only. For a single candidate, call `excalidraw_view_selection({name})` to verify the selection. If the canvas or subject remains ambiguous, ask which one. For one confirmed saved image, use its ID. For a crop or combined composition, use the returned snapshot attachment or snapshot path if available, or `reference: "selection"` while still selected. Group sketch strokes as `{elementIds: [...]}` for one rendered reference.
- **No selection** — stop before generation. Ask for an attachment, host file path or canvas name and image ID. If a request says “选中” and the snapshot is empty, ask immediately, even when there is only one matching object. Do not probe other IDs, search the filesystem, use Computer Use or generate a substitute. For unattended callers, report the missing input. Rendering strokes and whole-canvas exports needs a panel or headless renderer.

## Select the image model

For an explicit model or GIF, call `excalidraw_read({})` once, reusing any discovery result for this task. Match the requested provider and model to a configured **image profile name**. Pass that name in `profile`. DSH runtime names such as `headless` and model IDs are separate from image profiles. Never inspect credentials or settings files.

- For “Banana 3” match Nano Banana 3 specifically. Gemini-only layering, inpainting and upscaling need a compatible configuration. For “GPT Image 2.6” respect any requested variant.
- Without a model preference, omit `profile` for ordinary stills and let the host choose by role. For GIF use a listed GIF model. Prefer the matching generation role when several profiles qualify. If no profile qualifies, or the choice would change the requested model, report the gap and ask before substituting.
- GIF requires GPT Image 2.6 Flare or Sunburst and provider access. The GIF marker checks the model name only. Use `outputFormat: "gif"`, single mode, no transparency. Omit `placement`, `size` and `aspectRatio` for an ordinary single-image animation to preserve a supported source ratio. Defaults are 9 frames at 200 ms. Limits are 2–16 frames and 20–2000 ms. Describe a short repeating action with a stable subject and a seamless return.

## Example calls

Replace example profile names, paths and IDs with discovered values. Each block is one `excalidraw_generate_image` call.

**“用 Banana 3 把这张灯塔改成夜景”** — given a workspace image and a matching profile named `studio`, no open canvas needed.

```json
{"profile":"studio","reference":{"path":"photos/lighthouse.png"},"prompt":"保留灯塔、海岸线和原有构图，把光线改为入夜后的蓝调，塔灯映在水面。"}
```

**“用 GPT Image 2.6 把选中的潜艇做成循环 GIF”** — only after the selected image is confirmed as `sub-7` on `ocean` and `motion` matches the requested model.

```json
{"name":"ocean","profile":"motion","reference":{"elementId":"sub-7"},"outputFormat":"gif","prompt":"保留潜艇造型、位置和原构图。固定镜头，舷窗微光周期起伏，气泡缓慢上升，首尾无缝循环。"}
```

## Deliver and recover

Check `applied`, `placed` and `failed`. Report the actual model and available original file path, canvas path and element ID for reuse. Use the returned GIF metadata for actual frame count, timing and looping. Once saved, deliver the path directly without shell checks or re-export. A static snapshot cannot verify motion. Describe requested movements as intent unless you observed the animation. A layered SVG returns a frame ID. An inline document may have no separate image path. Use `excalidraw_export` for a rendered scene, never to deliver an original animated GIF.

On partial failure, preserve successes and identify failed items. After a timeout or placement error, check the saved canvas and any exported files before another paid call. If a tool or backend is missing, report the missing capability. Avoid UI automation, silent provider changes and blind retries.
