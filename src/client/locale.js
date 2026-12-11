/**
 * Copy for the canvas panel, registered in the Client locale service so the
 * panel follows the application language.
 *
 * @module dsh-excalidraw-canvas/client/locale
 */

/** Namespace registered with the Client locale service. */
export const NAMESPACE = 'excalidraw'

/** Simplified Chinese copy. */
const ZH = {
  'panel.title': '手绘画板',
  'guide.description': '在右侧面板里画流程图，和 Agent 一起改',
  'toolbar.canvas': '画布',
  'toolbar.new': '新建',
  'toolbar.reload': '重新载入',
  'toolbar.fit': '适应内容',
  'toolbar.themeSystem': '画布主题：跟随系统（点击切换浅色 · Shift+Alt+D 快速翻转）',
  'toolbar.themeLight': '画布主题：浅色（点击切换深色 · Shift+Alt+D 快速翻转）',
  'toolbar.themeDark': '画布主题：深色（点击跟随系统 · Shift+Alt+D 快速翻转）',
  'toolbar.fullscreen': '全屏（画布独占屏幕）',
  'toolbar.fullscreenExit': '退出全屏（Esc）',
  'toolbar.exitFullscreen': '退出全屏',
  'toolbar.fullscreenFailed': '这个环境没有可用的全屏面板',
  'toolbar.export': '保存图片（2×）· 有选中就只保存选中',
  'toolbar.download': '下载图片（2×）· 有选中就只下载选中',
  'toolbar.exportFormat': '选择保存格式',
  'toolbar.downloadFormat': '选择下载格式',
  'format.png': 'PNG · 透明背景，无损',
  'format.jpg': 'JPG · 白底，文件更小',
  'format.excalidrawPng': '可编辑 PNG (.excalidraw.png) · 内嵌场景',
  'format.excalidrawSvg': '可编辑 SVG (.excalidraw.svg) · 内嵌场景',
  'format.excalidrawJson': '自包含画布文件 (.excalidraw) · 内嵌全部图片',
  'toolbar.send': '把选区发到对话框',
  'toolbar.ai': 'AI 生图（文生图 / 多图层 / 后端设置）',
  'ai.title': 'AI 生成图片到画布',
  'ai.settings': '生图后端设置',
  'ai.promptPlaceholder': '描述要生成的画面、风格或元素…',
  'ai.layersPlaceholder': '每行一层，格式如：\nL1: 远景天空与森林背景（不透明）\nL2: 中景建筑（透明 RGBA）\nL3: 主体角色（透明 RGBA）',
  'ai.modeSingle': '单图生成',
  'ai.modeLayers': '自定义多图层',
  'ai.ratio': '比例',
  'ai.transparent': '透明底 RGBA',
  'ai.profile': '后端预设',
  'ai.profileDefault': '默认（顶层 / 广场绑定）',
  'ai.generate': '生成并放上画布',
  'ai.generating': '生成中…',
  'ai.done': '已生成图片并放到画布',
  'ai.unconfigured': '尚未配置生图后端，请先点击右上角设置图标配置 baseUrl / model / apiKey。',
  'ai.redraw': 'AI 重绘',
  'ai.redrawPlaceholder': '描述如何重绘或修改当前选区…',
  'ai.placeBeside': '放旁边',
  'ai.placeReplace': '替换原选区',
  'ai.splitLayers': '拆图层',
  'ai.splitAuto': '智能拆层（交由 Agent 分析景深）',
  'ai.splitManual': '自定义多图层 Prompt',
  'ai.splitBrief': '请分析画布 "{canvas}" 中选中的图片（elementId: {elementId}）的物理景深（动态决定 3–6 层，L1 不透明背景板 + L2..LN 原生透明 RGBA 图层），然后调用 excalidraw_generate_image（reference: { elementId: "{elementId}" }, placement: "frames", includeOriginal: true, includeComposite: true）把各层与合成预览放进 Layer Frame。',
  'ai.splitSent': '已把选中图片和智能拆层指令发到对话框，请确认发送由 Agent 分析景深并拆到 Layer Frame',
  'ai.splitCopied': '已复制拆层指令并附带图片，请粘贴到对话框',
  'ai.sendShort': '发到对话',
  'ai.cfgTitle': 'Image Backend 设置',
  'ai.cfgProvider': '后端类型',
  'ai.providerOpenAi': 'OpenAI 兼容 / Phalanx 网关',
  'ai.providerGemini': 'Google Gemini（Nano Banana）',
  'ai.providerCommand': '本地 CLI（JSON over stdio）',
  'ai.cfgBaseUrl': 'Base URL',
  'ai.cfgModel': '模型名称',
  'ai.cfgApiKey': 'API Key（留空保持现有密钥不变）',
  'ai.cfgKeySaved': '已保存密钥',
  'ai.cfgExecutable': '可执行文件路径',
  'ai.cfgArgs': '固定参数（空格分隔）',
  'ai.cfgConcurrency': '批量并发上限（1–6）',
  'ai.cfgProfileName': '另存为新预设（选填，留空更新当前选中配置）',
  'ai.cfgDeleteProfile': '删除当前预设',
  'ai.cfgProfileDeleted': '已删除命名预设',
  'ai.cfgSave': '保存配置',
  'ai.cfgTest': '测试连通',
  'ai.cfgTesting': '测试中…',
  'ai.cfgSaved': '生图后端配置已保存',
  'ai.cfgClose': '关闭',
  'settings.summary': '配置画布主题与外部 AI 生图后端（OpenAI 兼容 / Gemini / 本地 CLI）',
  'settings.canvasTitle': '画布偏好',
  'settings.canvasTheme': '画布主题',
  'settings.canvasThemeHint': '独立控制 Excalidraw 画布的明暗外观（实时同步到已打开的画布标签，不影响导出图片与文档内容）。',
  'settings.themeSystem': '跟随系统',
  'settings.themeLight': '浅色',
  'settings.themeDark': '深色',
  'settings.imageTitle': 'AI 生图后端',
  'settings.imageHint': '配置持久化在 $DSH_HOME/excalidraw-canvas/image-settings.json（兼容插件广场平台注入与多套 Profile 切换）。',
  'settings.storageTitle': '画布存储与瘦身',
  'settings.storageHint': '默认将图片二进制外置到同级 .excalidraw-assets/ 目录按哈希去重，.excalidraw 文档保持轻巧秒存；需要分享给外部工具时可在下载菜单导出自包含 .excalidraw。',
  'settings.storageMode': '存储模式',
  'settings.modeSidecar': '外置资产目录（默认）',
  'settings.modeInline': '单文件自包含',
  'settings.compression': '画布显示压缩',
  'settings.compressLossless': '保持原图（默认）',
  'settings.compressWebp': 'WebP 轻量显示',
  'settings.maxDimension': '显示长边上限',
  'settings.dimOriginal': '原尺寸',
  'settings.compressionNote': '开启 WebP 压缩时，.excalidraw-assets/ 中的无损原图始终完整保留不被覆盖；AI 重绘、拆图层以及切回「保持原图」时都会直接读取原图。',
  'settings.storageStats': '{canvases} 张画布（文档共 {docSize}）· 外置资产 {assets} 项（{assetSize}）· 可清理孤儿 {orphans} 项',
  'settings.storageSaved': '存储设置已保存',
  'settings.storageGc': '清理未使用资产',
  'settings.storageGcDone': '已清理 {removed} 项未使用资产，释放 {freed}',
  'settings.storageGcAborted': '有画布无法读取，已安全取消清理',
  'settings.storageMigrate': '应用到已有画布',
  'settings.storageMigrateDone': '已同步 {count} 张画布（文档体积：{before} → {after}）',
  'send.none': '先在画布上选中要发送的元素',
  'send.original': '已投递原图（保持原始分辨率）',
  'send.done': '选区已放进对话框',
  'send.copied': '没投进对话框，已复制为图片，可直接粘贴',
  'send.failed': '发送选区失败',
  'export.done': '已保存 PNG 到画布旁边（2×）',
  'export.doneSelection': '已保存选中元素 PNG（2×）',
  'export.doneJpg': '已保存 JPG（白底，2×）到画布旁边',
  'export.doneJpgSelection': '已保存选中元素 JPG（白底，2×）',
  'export.doneEditablePng': '已保存可编辑 PNG（.excalidraw.png，含场景）',
  'export.doneEditableSvg': '已保存可编辑 SVG（.excalidraw.svg，含场景）',
  'export.downloaded': '已开始下载 PNG（2×）',
  'export.downloadedSelection': '已开始下载选中元素 PNG（2×）',
  'export.downloadedJpg': '已开始下载 JPG（白底，2×）',
  'export.downloadedJpgSelection': '已开始下载选中元素 JPG（白底，2×）',
  'export.downloadedEditablePng': '已开始下载可编辑 PNG（.excalidraw.png）',
  'export.downloadedEditableSvg': '已开始下载可编辑 SVG（.excalidraw.svg）',
  'export.downloadedExcalidraw': '已开始下载自包含 .excalidraw 文件（含全部图片）',
  'status.saved': '已保存',
  'status.saving': '保存中…',
  'status.loading': '载入中…',
  'status.error': '出错',
  'status.conflict': '文件已在别处被修改',
  'claim.other': '这个画布正在另一个面板打开，此处只读',
  'claim.takeOver': '在此编辑',
  'agent.applied': 'Agent 更新了画布',
  'agent.drawing': 'Agent 正在绘制…',
  'conflict.merged': '已自动合并外部修改',
  'conflict.mergedWithMine': '已自动合并外部修改（冲突元素保留你的版本）',
  'conflict.title': '磁盘上的文件已改变',
  'conflict.body': '保存会覆盖别人的修改。先载入最新版本，或继续保留当前画布。',
  'conflict.reload': '载入磁盘版本',
  'conflict.keep': '保留我的画布',
  'empty.title': '还没有画布',
  'empty.body': '让 Agent 画一张，或者现在新建一张空白画布。',
  'empty.create': '新建画布',
  'viewer.handoff': '这个文件在画布标签里打开，这里不再重复加载它。',
  'viewer.reopen': '切到画布标签',
  'prompt.name': '新画布的名称',
  'prompt.ok': '创建',
  'prompt.cancel': '取消',
  'prompt.dismiss': '知道了',
  'prompt.invalid': '画布名称只能包含字母、数字、空格和 . _ -',
  'prompt.exists': '同名画布已经存在',
  'error.load': '无法载入画布',
  'error.save': '无法保存画布',
  'error.ops': '应用 Agent 的改动失败',
  'error.export': '导出失败',
}

/** English copy. */
const EN = {
  'panel.title': 'Sketch canvas',
  'guide.description': 'Draw diagrams in the right panel, together with the agent',
  'toolbar.canvas': 'Canvas',
  'toolbar.new': 'New',
  'toolbar.reload': 'Reload',
  'toolbar.fit': 'Fit',
  'toolbar.themeSystem': 'Canvas theme: System (click for Light · Shift+Alt+D to flip)',
  'toolbar.themeLight': 'Canvas theme: Light (click for Dark · Shift+Alt+D to flip)',
  'toolbar.themeDark': 'Canvas theme: Dark (click for System · Shift+Alt+D to flip)',
  'toolbar.export': 'Save image (2x) - only the selection if anything is selected',
  'toolbar.download': 'Download image (2x) - only the selection if anything is selected',
  'toolbar.exportFormat': 'Choose the save format',
  'toolbar.downloadFormat': 'Choose the download format',
  'format.png': 'PNG - transparent, lossless',
  'format.jpg': 'JPG - white background, smaller file',
  'format.excalidrawPng': 'Editable PNG (.excalidraw.png) - embedded scene',
  'format.excalidrawSvg': 'Editable SVG (.excalidraw.svg) - embedded scene',
  'format.excalidrawJson': 'Self-contained canvas (.excalidraw, inline images)',
  'toolbar.send': 'Send selection to the conversation',
  'toolbar.ai': 'AI Image Generation (text-to-image / layers / backend settings)',
  'ai.title': 'Generate Image onto Canvas',
  'ai.settings': 'Image Backend settings',
  'ai.promptPlaceholder': 'Describe the illustration, style, or element to generate…',
  'ai.layersPlaceholder': 'One layer per line, e.g.:\nL1: Opaque sky and distant hills background\nL2: Midground trees (transparent RGBA)\nL3: Hero subject (transparent RGBA)',
  'ai.modeSingle': 'Single image',
  'ai.modeLayers': 'Custom layers',
  'ai.ratio': 'Aspect',
  'ai.transparent': 'Transparent RGBA',
  'ai.profile': 'Backend',
  'ai.profileDefault': 'Default (top-level / catalog)',
  'ai.generate': 'Generate onto Canvas',
  'ai.generating': 'Generating…',
  'ai.done': 'Generated image placed on Canvas',
  'ai.unconfigured': 'No Image Backend configured yet. Click the gear icon to set baseUrl, model, and apiKey.',
  'ai.redraw': 'AI Redraw',
  'ai.redrawPlaceholder': 'Describe how to redraw or edit this selection…',
  'ai.placeBeside': 'Beside',
  'ai.placeReplace': 'Replace',
  'ai.splitLayers': 'Split Layers',
  'ai.splitAuto': 'Smart split (Agent depth analysis)',
  'ai.splitManual': 'Custom manual layer prompts',
  'ai.splitBrief': 'Analyze the physical depth planes of the selected image (elementId: {elementId}) on Canvas "{canvas}" (dynamically pick 3–6 layers: L1 opaque background plate + L2..LN native RGBA transparent PNGs), then call excalidraw_generate_image (reference: { elementId: "{elementId}" }, placement: "frames", includeOriginal: true, includeComposite: true) to place each plane and a composite preview into Layer Frames.',
  'ai.splitSent': 'Sent selected image and layer-split brief to chat for multimodal depth analysis',
  'ai.splitCopied': 'Copied layer-split brief — paste it in the conversation',
  'ai.sendShort': 'To Chat',
  'ai.cfgTitle': 'Image Backend Settings',
  'ai.cfgProvider': 'Provider',
  'ai.providerOpenAi': 'OpenAI-compatible / Phalanx Gateway',
  'ai.providerGemini': 'Google Gemini (Nano Banana)',
  'ai.providerCommand': 'Local CLI (JSON over stdio)',
  'ai.cfgBaseUrl': 'Base URL',
  'ai.cfgModel': 'Model',
  'ai.cfgApiKey': 'API Key (leave blank to keep existing key)',
  'ai.cfgKeySaved': 'Saved key',
  'ai.cfgExecutable': 'Executable path',
  'ai.cfgArgs': 'Fixed args (space-separated)',
  'ai.cfgConcurrency': 'Batch concurrency cap (1–6)',
  'ai.cfgProfileName': 'Save as new profile (optional; blank updates active config)',
  'ai.cfgDeleteProfile': 'Delete profile',
  'ai.cfgProfileDeleted': 'Deleted profile',
  'ai.cfgSave': 'Save',
  'ai.cfgTest': 'Test connection',
  'ai.cfgTesting': 'Testing…',
  'ai.cfgSaved': 'Image Backend settings saved',
  'ai.cfgClose': 'Close',
  'settings.summary': 'Configure canvas theme and external AI Image Backends (OpenAI-compatible / Gemini / local CLI)',
  'settings.canvasTitle': 'Canvas Preferences',
  'settings.canvasTheme': 'Canvas theme',
  'settings.canvasThemeHint': 'Independently controls the Excalidraw canvas appearance (updates open canvas tabs live without mutating saved scenes or exports).',
  'settings.themeSystem': 'System',
  'settings.themeLight': 'Light',
  'settings.themeDark': 'Dark',
  'settings.imageTitle': 'AI Image Backend',
  'settings.imageHint': 'Persisted to $DSH_HOME/excalidraw-canvas/image-settings.json (compatible with plugin catalog injection and named profiles).',
  'settings.storageTitle': 'Canvas Storage & Optimization',
  'settings.storageHint': 'By default, binary images are content-addressed in a sibling .excalidraw-assets/ folder so .excalidraw files stay tiny. Export a self-contained .excalidraw anytime from the Download menu.',
  'settings.storageMode': 'Storage mode',
  'settings.modeSidecar': 'External assets (default)',
  'settings.modeInline': 'Single-file inline',
  'settings.compression': 'Display compression',
  'settings.compressLossless': 'Keep originals (default)',
  'settings.compressWebp': 'WebP display copy',
  'settings.maxDimension': 'Max display edge',
  'settings.dimOriginal': 'Original',
  'settings.compressionNote': 'Enabling WebP creates a lightweight display derivative while keeping the untouched lossless original in .excalidraw-assets/. AI Redraw, Split Layers, and switching back to lossless always read the original.',
  'settings.storageStats': '{canvases} canvases ({docSize} docs) · {assets} sidecar assets ({assetSize}) · {orphans} reclaimable',
  'settings.storageSaved': 'Storage settings saved',
  'settings.storageGc': 'Clean unused assets',
  'settings.storageGcDone': 'Cleaned {removed} unused asset(s), freed {freed}',
  'settings.storageGcAborted': 'Skipped cleanup because a canvas could not be read safely',
  'settings.storageMigrate': 'Apply to existing canvases',
  'settings.storageMigrateDone': 'Updated {count} canvas(es) (docs: {before} → {after})',
  'send.none': 'Select the elements to send first',
  'send.original': 'Original image sent at its own resolution',
  'send.done': 'Selection added to the conversation',
  'send.copied': 'Could not reach the composer, so the selection is on the clipboard',
  'send.failed': 'Could not send the selection',
  'export.done': 'Saved PNG beside the canvas (2x)',
  'export.doneSelection': 'Saved the selected elements as PNG (2x)',
  'export.doneJpg': 'Saved JPG (white background, 2x) beside the canvas',
  'export.doneJpgSelection': 'Saved the selected elements as JPG (white background, 2x)',
  'export.doneEditablePng': 'Saved editable PNG (.excalidraw.png) with embedded scene',
  'export.doneEditableSvg': 'Saved editable SVG (.excalidraw.svg) with embedded scene',
  'export.downloaded': 'Downloading PNG (2x)',
  'export.downloadedSelection': 'Downloading the selected elements as PNG (2x)',
  'export.downloadedJpg': 'Downloading JPG (white background, 2x)',
  'export.downloadedJpgSelection': 'Downloading the selected elements as JPG (white background, 2x)',
  'export.downloadedEditablePng': 'Downloading editable PNG (.excalidraw.png)',
  'export.downloadedEditableSvg': 'Downloading editable SVG (.excalidraw.svg)',
  'export.downloadedExcalidraw': 'Downloading self-contained .excalidraw (all images embedded)',
  'status.saved': 'Saved',
  'status.saving': 'Saving…',
  'status.loading': 'Loading…',
  'status.error': 'Error',
  'status.conflict': 'The file changed on disk',
  'claim.other': 'This canvas is open in another panel; this view is read-only',
  'claim.takeOver': 'Edit here',
  'agent.applied': 'The agent updated the canvas',
  'agent.drawing': 'The agent is drawing…',
  'conflict.merged': 'Merged external changes',
  'conflict.mergedWithMine': 'Merged external changes (kept your edits on overlapping elements)',
  'conflict.title': 'The file changed on disk',
  'conflict.body': 'Saving now would overwrite that change. Load the disk version, or keep this canvas.',
  'conflict.reload': 'Load disk version',
  'conflict.keep': 'Keep my canvas',
  'empty.title': 'No canvas yet',
  'empty.body': 'Ask the agent to draw one, or create an empty canvas now.',
  'empty.create': 'New canvas',
  'viewer.handoff': 'This file is open in the canvas tab, so it is not loaded twice.',
  'viewer.reopen': 'Go to the canvas tab',
  'prompt.name': 'Name for the new canvas',
  'prompt.ok': 'Create',
  'prompt.cancel': 'Cancel',
  'prompt.dismiss': 'Dismiss',
  'prompt.invalid': 'Use letters, digits, spaces and . _ - in a canvas name',
  'prompt.exists': 'A canvas with that name already exists',
  'error.load': 'Could not load the canvas',
  'error.save': 'Could not save the canvas',
  'error.ops': 'Applying the agent change failed',
  'error.export': 'Export failed',
}

/** Every dictionary by locale id. */
export const DICTIONARIES = { zh: ZH, en: EN }

/**
 * The dictionary for one active locale.
 * @param active - locale id such as `zh` or `en`.
 * @returns its dictionary, falling back to English.
 */
export function dictionaryFor(active) {
  const id = String(active ?? '')
  if (id.startsWith('zh') && /(tw|hk|mo|hant)/i.test(id)) return ZH
  return DICTIONARIES[id.slice(0, 2)] ?? EN
}

/**
 * Register the copy with the locale service.
 * @param locale - the Client locale service, when present.
 * @returns disposers for the registrations.
 */
export function registerLocale(locale) {
  const disposers = []
  if (locale === undefined || typeof locale.register !== 'function') return disposers
  for (const [id, dictionary] of Object.entries(DICTIONARIES)) {
    try {
      disposers.push(locale.register(NAMESPACE, id, dictionary))
    } catch {
      // A locale service with a different shape leaves the built-in copy in place.
    }
  }
  return disposers
}

/**
 * Build the translate function the panel uses.
 * @param locale - the Client locale service, when present.
 * @returns a `t(key)` reader with the current language applied.
 */
export function createTranslate(locale) {
  const snapshot = () => {
    try {
      return locale?.getSnapshot?.() ?? locale?.getLocale?.() ?? {}
    } catch {
      return {}
    }
  }
  return (key) => {
    const state = snapshot()
    const active = state?.active ?? state?.preference ?? state?.id
    const dictionary = dictionaryFor(active)
    return dictionary[key] ?? EN[key] ?? key
  }
}
