# Depth layers and editable posters

## Choose the deliverable

For moving or changing a heading, first check whether it already has a native text ID. Edit that ID directly. For a flat poster, use `svg_layering` with the source and request separate text for each editable field. Compare the returned editable text count and content with the requested fields. An SVG can contain rasterized lettering. If the count is zero, report the limitation. Keep the original. Font slots approximate the source typeface.

For objects that must align with a photo, use `segment`. For a stylized scene with separable layers and hidden areas that need reconstruction, use `decompose`. A previous café photo decomposition rotated a table and made it 1.45× too tall. Keep the source aspect ratio and check registration.

## Build a depth stack

1. **Plate first, one call** when a full stack is requested. Use `single` with the original reference, an opaque background, and a prompt to remove the foreground objects and fill their footprints while preserving camera position and framing. Skip this step for a cutout alone.
2. **Then batch the foreground objects** in one `segment` tool call. The backend makes one request per object. Use one noun phrase per item, in far-to-near order. The host asks for the original canvas position, scale, lighting, and edge detail. Preserve the same source and canvas name throughout.
   ```jsonc
   {
     "name": "cafe",
     "mode": "segment",
     "reference": { "elementId": "image-abc123" },
     "aspectRatio": "1:1",
     "items": [
       { "layerId": "L2", "role": "midground",  "description": "the large tree with its canopy and the lamp post behind the table" },
       { "layerId": "L3", "role": "subject",    "description": "the seated woman in the linen shirt holding the iced coffee" },
       { "layerId": "L4", "role": "foreground", "description": "the wooden table with the open book, the water glass and the small saucer" }
     ]
   }
   ```

3. For one composite, use `excalidraw_add_images` with the returned plate and cutout element IDs and `layout: "layered_frame"`. Match dimensions and order by increasing `z`.

For `decompose`, send one call with 3–6 `items`, starting with the opaque plate, followed by far-to-near layers. Use `placement: "frames"`, `includeOriginal: true` and `includeComposite: true` for comparison. Leave transparency off. Separate ordinary image generations can change framing on every layer.

## Verify before regenerating

1. Check draw order with `excalidraw_read`. The last child paints on top.
2. Compare visible bounds to the original. If an object shifted or changed scale, reordering cannot fix it. Check the cutout's alpha channel and look for opaque margins or missing material.
3. Check the composite against the original when a renderer is available. Distinguish observed errors from unverified geometry.
4. A partial batch may already contain usable results. Retain those IDs. On 429, 503 or timeout, check saved output before retrying. When placement fails with large files (four layers of 9 MB already total 36 MB), check any requested `exportDir` and reinsert saved layers with `excalidraw_add_images`. Avoid repeating paid work.

## Text behind a subject

Use this multi-step approach when the user wants independently movable text behind a real subject. Reuse existing plates and cutouts where possible. Obtain a clean background without lettering and a transparent foreground cutout from the original. Keep copy exactly as supplied. Choose a close font slot (7 display, 9 serif, 6 clean sans, 3 mono), ensure contrast, and keep key letters legible through the overlap.

Assemble with `excalidraw_add_images`. Replace all sample IDs with returned IDs. Interleave text at z=20 between the background at 10 and foreground at 30. A caption above the subject can use 40.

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
