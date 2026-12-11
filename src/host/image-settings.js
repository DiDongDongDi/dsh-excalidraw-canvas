/**
 * Pluggable Image Backend settings store for `dsh-excalidraw-canvas`.
 *
 * Lives under `$DSH_HOME/excalidraw-canvas/image-settings.json` (mode `0600`)
 * with flat top-level `{ provider, baseUrl, model, apiKey }` fields so
 * `dsh-phalanx` Plugin Catalog (`json-settings` / `deferredUpstream`) can bind
 * managed image service slots directly without custom adapters, while local
 * users can also maintain multiple named `profiles`.
 *
 * Every read reloads fresh from disk so platform token rotations take effect
 * immediately without restarting DSH; every UI save re-reads inside a per-file
 * lock and merges only changed fields so untouched tokens are never clobbered.
 *
 * @module dsh-excalidraw-canvas/host/image-settings
 */
import { randomUUID } from 'node:crypto'
import { access, chmod, constants, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** Supported Image Backend provider kinds. */
export const IMAGE_PROVIDERS = ['openai', 'ark', 'gemini', 'command']

/** Supported capability-based Backend Roles. */
export const BACKEND_ROLES = ['generate', 'layering']

/** Canonical profile key representing the top-level / platform-managed backend. */
export const DEFAULT_PROFILE_KEY = 'default'

/** Default API base URLs when a provider is chosen without an explicit baseUrl. */
export const DEFAULT_BASE_URLS = {
  openai: 'https://api.openai.com/v1',
  ark: 'https://ark.cn-beijing.volces.com/api/v3',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
}

/** Default model names when a provider is chosen without an explicit model. */
export const DEFAULT_MODELS = {
  openai: 'gpt-image-1',
  ark: 'doubao-seedream-4-5-251128',
  gemini: 'gemini-2.5-flash-image',
}

const DEFAULT_CONCURRENCY = 3
const MIN_CONCURRENCY = 1
const MAX_CONCURRENCY = 6
const PROBE_TIMEOUT_MS = 10_000

/** Per-path write lock serializing settings saves inside this process. */
const settingsLocks = new Map()

async function withSettingsLock(file, run) {
  const prior = settingsLocks.get(file) ?? Promise.resolve()
  let release
  const gate = new Promise(resolve => { release = resolve })
  const tail = prior.then(() => gate)
  settingsLocks.set(file, tail)
  await prior
  try {
    return await run()
  } finally {
    release()
    tail.then(() => {
      if (settingsLocks.get(file) === tail) settingsLocks.delete(file)
    })
  }
}

/** Resolve the mode-0600 JSON settings file path under `$DSH_HOME`. */
export function settingsFilePath() {
  const home = process.env.DSH_HOME && process.env.DSH_HOME.trim() !== ''
    ? process.env.DSH_HOME.trim()
    : join(homedir(), '.dsh')
  return join(home, 'excalidraw-canvas', 'image-settings.json')
}

/** Redact an API key for safe browser display. */
export function maskApiKey(value) {
  if (typeof value !== 'string' || value.trim() === '') return ''
  const trimmed = value.trim()
  if (trimmed.length <= 8) return '••••'
  return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`
}

/** Clamp batch concurrency to `[1, 6]` with default `3`. */
export function clampConcurrency(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return DEFAULT_CONCURRENCY
  return Math.min(MAX_CONCURRENCY, Math.max(MIN_CONCURRENCY, Math.round(num)))
}

function cleanString(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function normalizeProvider(value) {
  const raw = cleanString(value).toLowerCase()
  return IMAGE_PROVIDERS.includes(raw) ? raw : ''
}

function normalizeCommand(value) {
  if (!value || typeof value !== 'object') return null
  const executable = cleanString(value.executable)
  if (executable === '') return null
  const args = Array.isArray(value.args) ? value.args.map(item => String(item)) : []
  return { executable, args }
}

/** Read raw JSON settings file from disk, or null if absent/unparseable. */
async function readRawSettingsFile(file = settingsFilePath()) {
  try {
    const text = await readFile(file, 'utf8')
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

function normalizeEntry(raw, fallbackConcurrency = DEFAULT_CONCURRENCY) {
  const provider = normalizeProvider(raw?.provider)
  const baseUrl = cleanString(raw?.baseUrl) || (provider && DEFAULT_BASE_URLS[provider] ? DEFAULT_BASE_URLS[provider] : '')
  const model = cleanString(raw?.model) || (provider && DEFAULT_MODELS[provider] ? DEFAULT_MODELS[provider] : '')
  const apiKey = cleanString(raw?.apiKey)
  const command = normalizeCommand(raw?.command)
  const concurrency = clampConcurrency(raw?.concurrency ?? fallbackConcurrency)
  const watermark = provider === 'ark' ? raw?.watermark === true : undefined
  return {
    provider,
    baseUrl,
    model,
    apiKey,
    command,
    concurrency,
    ...(watermark !== undefined ? { watermark } : {}),
  }
}

function isConfiguredBackend(backend) {
  if (!backend || !IMAGE_PROVIDERS.includes(backend.provider)) return false
  if (backend.provider === 'command') return backend.command !== null
  return backend.baseUrl !== '' && backend.model !== '' && backend.apiKey !== ''
}

function hasTopLevelBackendFields(raw) {
  if (!raw) return false
  if (normalizeProvider(raw.provider) !== '') return true
  if (cleanString(raw.baseUrl) !== '' || cleanString(raw.model) !== '' || cleanString(raw.apiKey) !== '') return true
  if (normalizeCommand(raw.command) !== null) return true
  return false
}

function backendFromPluginConfig(pluginConfig) {
  if (!pluginConfig || typeof pluginConfig !== 'object') return null
  const provider = normalizeProvider(pluginConfig.imageProvider)
  const baseUrl = cleanString(pluginConfig.imageBaseUrl)
  const model = cleanString(pluginConfig.imageModel)
  const apiKey = cleanString(pluginConfig.imageApiKey)
  if (provider === '' && baseUrl === '' && model === '' && apiKey === '') return null
  const resolvedProvider = provider || (baseUrl.includes('googleapis.com') ? 'gemini' : 'openai')
  return normalizeEntry({
    provider: resolvedProvider,
    baseUrl,
    model,
    apiKey,
    concurrency: pluginConfig.imageConcurrency,
  })
}

function backendFromEnv() {
  const explicitProvider = normalizeProvider(process.env.EXCALIDRAW_IMAGE_PROVIDER)
  const explicitKey = cleanString(process.env.EXCALIDRAW_IMAGE_API_KEY)
  const explicitBaseUrl = cleanString(process.env.EXCALIDRAW_IMAGE_BASE_URL)
  const explicitModel = cleanString(process.env.EXCALIDRAW_IMAGE_MODEL)
  const geminiKey = cleanString(process.env.GEMINI_API_KEY)
  const openaiKey = cleanString(process.env.OPENAI_API_KEY)

  let provider = explicitProvider
  if (provider === '') {
    if (explicitKey !== '') provider = explicitBaseUrl.includes('googleapis.com') ? 'gemini' : 'openai'
    else if (geminiKey !== '') provider = 'gemini'
    else if (openaiKey !== '') provider = 'openai'
  }
  if (provider === '') return null
  const apiKey = explicitKey || (provider === 'gemini' ? geminiKey : provider === 'openai' ? openaiKey : '')
  if (provider !== 'command' && apiKey === '' && explicitBaseUrl === '' && explicitModel === '') return null
  return normalizeEntry({
    provider,
    baseUrl: explicitBaseUrl,
    model: explicitModel,
    apiKey,
    concurrency: process.env.EXCALIDRAW_IMAGE_CONCURRENCY,
  })
}

function normalizeRoleTarget(value, namedProfiles) {
  const raw = cleanString(value)
  if (raw === '') return null
  if (raw === DEFAULT_PROFILE_KEY) return DEFAULT_PROFILE_KEY
  return namedProfiles[raw] ? raw : null
}

function resolveDefaultEntry(raw, pluginConfig, fileConcurrency) {
  if (hasTopLevelBackendFields(raw)) {
    const backend = normalizeEntry(raw, fileConcurrency)
    return { profileKey: DEFAULT_PROFILE_KEY, backend, configured: isConfiguredBackend(backend), source: 'file' }
  }
  const fromConfig = backendFromPluginConfig(pluginConfig)
  if (fromConfig !== null) {
    return { profileKey: DEFAULT_PROFILE_KEY, backend: fromConfig, configured: isConfiguredBackend(fromConfig), source: 'config' }
  }
  const fromEnv = backendFromEnv()
  if (fromEnv !== null) {
    return { profileKey: DEFAULT_PROFILE_KEY, backend: fromEnv, configured: isConfiguredBackend(fromEnv), source: 'env' }
  }
  return {
    profileKey: DEFAULT_PROFILE_KEY,
    backend: { provider: '', baseUrl: '', model: '', apiKey: '', command: null, concurrency: fileConcurrency },
    configured: false,
    source: 'none',
  }
}

/**
 * Resolve the active Image Backend fresh from disk on every call.
 * Precedence: `$DSH_HOME` JSON file > plugin `Config` > environment variables.
 *
 * Accepts either a legacy profile-name string or a structured options object:
 * `{ profile, role, requiresGemini, preferAlpha }`.
 *
 * @param pluginConfig - resolved DSH plugin config.
 * @param profileOrOptions - optional named profile string or role routing options.
 */
export async function resolveImageBackend(pluginConfig = {}, profileOrOptions = null) {
  const file = settingsFilePath()
  const raw = await readRawSettingsFile(file)
  const rawProfiles = raw?.profiles && typeof raw.profiles === 'object' && !Array.isArray(raw.profiles)
    ? raw.profiles
    : {}
  const fileConcurrency = clampConcurrency(raw?.concurrency ?? pluginConfig?.imageConcurrency ?? process.env.EXCALIDRAW_IMAGE_CONCURRENCY)

  const namedProfiles = {}
  for (const [name, entry] of Object.entries(rawProfiles)) {
    const trimmed = typeof name === 'string' ? name.trim() : ''
    if (trimmed !== '' && trimmed !== DEFAULT_PROFILE_KEY && entry && typeof entry === 'object') {
      namedProfiles[trimmed] = normalizeEntry(entry, fileConcurrency)
    }
  }

  const defaultEntry = resolveDefaultEntry(raw, pluginConfig, fileConcurrency)
  const activeProfile = typeof raw?.activeProfile === 'string'
    && raw.activeProfile.trim() !== ''
    && namedProfiles[raw.activeProfile.trim()]
    ? raw.activeProfile.trim()
    : null
  const roles = {
    generate: normalizeRoleTarget(raw?.roles?.generate, namedProfiles),
    layering: normalizeRoleTarget(raw?.roles?.layering, namedProfiles),
  }

  const entryOf = (key) => {
    if (key === DEFAULT_PROFILE_KEY) return defaultEntry
    if (namedProfiles[key]) {
      const backend = namedProfiles[key]
      return { profileKey: key, backend, configured: isConfiguredBackend(backend), source: 'file' }
    }
    return null
  }

  const legacyActiveEntry = () => (activeProfile !== null ? entryOf(activeProfile) : defaultEntry)

  const opts = typeof profileOrOptions === 'string'
    ? { profile: profileOrOptions }
    : (profileOrOptions && typeof profileOrOptions === 'object' ? profileOrOptions : {})
  const explicitProfile = cleanString(opts.profile)
  const role = BACKEND_ROLES.includes(opts.role) ? opts.role : null
  const requiresGemini = opts.requiresGemini === true
  const preferAlpha = opts.preferAlpha === true

  const pack = (chosen, fallbackUsed = false) => ({
    configured: chosen.configured,
    source: chosen.source,
    activeProfile: chosen.profileKey === DEFAULT_PROFILE_KEY ? null : chosen.profileKey,
    profile: chosen.profileKey,
    role,
    fallbackUsed,
    concurrency: chosen.backend.concurrency,
    backend: chosen.backend,
    profiles: namedProfiles,
    roles,
    defaultEntry,
    file,
  })

  if (explicitProfile !== '') {
    const chosen = entryOf(explicitProfile)
    if (chosen === null) {
      throw new Error(`image backend profile "${explicitProfile}" does not exist`)
    }
    if (requiresGemini && chosen.configured && chosen.backend.provider !== 'gemini') {
      throw new Error(
        `Backend profile "${chosen.profileKey}" uses provider "${chosen.backend.provider}", `
        + 'but this mode requires a Gemini (Nano Banana) profile. Choose a Gemini profile or leave profile unset for automatic role routing.',
      )
    }
    return pack(chosen, false)
  }

  let chosen = role !== null && roles[role] !== null
    ? (entryOf(roles[role]) ?? legacyActiveEntry())
    : legacyActiveEntry()
  let fallbackUsed = false

  // When unpinned, prefer a configured compatible profile if the primary role target lacks the capability.
  const candidateKeys = [
    ...(roles.layering ? [roles.layering] : []),
    ...(roles.generate ? [roles.generate] : []),
    DEFAULT_PROFILE_KEY,
    ...Object.keys(namedProfiles),
  ]
  const uniqueCandidateEntries = []
  const seenKeys = new Set()
  for (const key of candidateKeys) {
    if (seenKeys.has(key)) continue
    seenKeys.add(key)
    const entry = entryOf(key)
    if (entry && entry.configured) uniqueCandidateEntries.push(entry)
  }

  if (requiresGemini && (!chosen.configured || chosen.backend.provider !== 'gemini')) {
    const geminiFallback = uniqueCandidateEntries.find(entry => entry.backend.provider === 'gemini')
    if (geminiFallback) {
      chosen = geminiFallback
      fallbackUsed = true
    }
  } else if (preferAlpha && (!chosen.configured || (chosen.backend.provider !== 'gemini' && chosen.backend.provider !== 'openai'))) {
    const alphaFallback = uniqueCandidateEntries.find(entry => entry.backend.provider === 'gemini')
      ?? uniqueCandidateEntries.find(entry => entry.backend.provider === 'openai')
    if (alphaFallback) {
      chosen = alphaFallback
      fallbackUsed = true
    }
  }

  return pack(chosen, fallbackUsed)
}

function sanitizeProfileSummary(name, entry, extra = {}) {
  return {
    name,
    provider: entry.provider,
    baseUrl: entry.baseUrl,
    model: entry.model,
    command: entry.command,
    concurrency: entry.concurrency,
    ...(entry.provider === 'ark' ? { watermark: entry.watermark === true } : {}),
    configured: isConfiguredBackend(entry),
    hasApiKey: entry.apiKey !== '',
    apiKeyPreview: maskApiKey(entry.apiKey),
    ...extra,
  }
}

/** Browser-safe public summary of Image Backend configuration (never exposes raw secrets). */
export async function publicImageConfig(pluginConfig = {}) {
  const resolved = await resolveImageBackend(pluginConfig)
  const resolvedGenerate = await resolveImageBackend(pluginConfig, { role: 'generate' })
  const resolvedLayering = await resolveImageBackend(pluginConfig, { role: 'layering', requiresGemini: true })
  const resolvedTransparent = await resolveImageBackend(pluginConfig, { role: 'layering', preferAlpha: true })
  const { backend, defaultEntry } = resolved
  const profiles = Object.entries(resolved.profiles).map(([name, entry]) => sanitizeProfileSummary(name, entry))
  const defaultBackend = sanitizeProfileSummary(DEFAULT_PROFILE_KEY, defaultEntry.backend, {
    source: defaultEntry.source,
  })
  const summarizeRole = (r) => ({
    profile: r.profile,
    provider: r.backend.provider,
    model: r.backend.model,
    configured: r.configured,
    fallbackUsed: r.fallbackUsed === true,
  })
  return {
    configured: resolved.configured || resolvedGenerate.configured || resolvedLayering.configured || resolvedTransparent.configured,
    source: resolved.source,
    activeProfile: resolved.activeProfile,
    concurrency: resolved.concurrency,
    active: {
      provider: backend.provider,
      baseUrl: backend.baseUrl,
      model: backend.model,
      command: backend.command,
    },
    hasApiKey: backend.apiKey !== '',
    apiKeyPreview: maskApiKey(backend.apiKey),
    defaultBackend,
    roles: resolved.roles,
    resolvedRoles: {
      generate: summarizeRole(resolvedGenerate),
      layering: summarizeRole(resolvedLayering),
      transparent: summarizeRole(resolvedTransparent),
    },
    profiles,
  }
}

function applyEntryPatch(existing, patch) {
  const next = { ...(existing && typeof existing === 'object' ? existing : {}) }
  if (patch.provider !== undefined) {
    const provider = normalizeProvider(patch.provider)
    if (provider === '') throw new Error(`unsupported image provider "${String(patch.provider)}"`)
    next.provider = provider
  }
  if (patch.baseUrl !== undefined) next.baseUrl = cleanString(patch.baseUrl)
  if (patch.model !== undefined) next.model = cleanString(patch.model)
  // Preserve existing token on disk whenever apiKey is omitted or left blank in the UI.
  if (patch.clearApiKey === true) {
    delete next.apiKey
  } else if (typeof patch.apiKey === 'string' && patch.apiKey.trim() !== '') {
    next.apiKey = patch.apiKey.trim()
  }
  if (patch.command !== undefined) {
    if (patch.command === null) delete next.command
    else {
      const normalized = normalizeCommand(patch.command)
      if (normalized === null) throw new Error('command backend requires a non-empty executable path')
      next.command = normalized
    }
  }
  if (patch.concurrency !== undefined) {
    next.concurrency = clampConcurrency(patch.concurrency)
  }
  if (patch.watermark !== undefined) {
    next.watermark = patch.watermark === true
  }
  return next
}

/**
 * Atomically merge partial UI edits into `$DSH_HOME/excalidraw-canvas/image-settings.json`
 * (mode `0600`) inside a per-file lock so untouched platform-managed tokens stay intact.
 */
export async function saveImageConfig(patch = {}, pluginConfig = {}) {
  const file = settingsFilePath()
  await withSettingsLock(file, async () => {
    const existing = (await readRawSettingsFile(file)) ?? {}
    const next = { ...existing }
    const profiles = { ...(existing.profiles && typeof existing.profiles === 'object' ? existing.profiles : {}) }

    const nextRoles = {
      ...(existing.roles && typeof existing.roles === 'object' && !Array.isArray(existing.roles) ? existing.roles : {}),
    }

    if (typeof patch.deleteProfile === 'string' && patch.deleteProfile.trim() !== '') {
      const target = patch.deleteProfile.trim()
      if (target === DEFAULT_PROFILE_KEY) {
        throw new Error('cannot delete the default top-level backend configuration')
      }
      delete profiles[target]
      if (next.activeProfile === target) next.activeProfile = null
      for (const roleKey of BACKEND_ROLES) {
        if (nextRoles[roleKey] === target) nextRoles[roleKey] = null
      }
      next.profiles = profiles
      if (Object.keys(nextRoles).length > 0) next.roles = nextRoles
    } else if (typeof patch.profileName === 'string' && patch.profileName.trim() !== '') {
      const name = patch.profileName.trim()
      if (name === DEFAULT_PROFILE_KEY) {
        const mergedTop = applyEntryPatch(next, patch)
        Object.assign(next, mergedTop)
        if (patch.activate === true) next.activeProfile = null
      } else {
        profiles[name] = applyEntryPatch(profiles[name], patch)
        next.profiles = profiles
        if (patch.activate === true) next.activeProfile = name
      }
    } else {
      // Editing top-level fields (or switching activeProfile).
      const hasFieldPatch = ['provider', 'baseUrl', 'model', 'apiKey', 'clearApiKey', 'command', 'concurrency', 'watermark']
        .some(key => patch[key] !== undefined)
      if (hasFieldPatch) {
        const mergedTop = applyEntryPatch(next, patch)
        Object.assign(next, mergedTop)
      }
      if (patch.activeProfile !== undefined) {
        if (patch.activeProfile === null || patch.activeProfile === '' || patch.activeProfile === DEFAULT_PROFILE_KEY) {
          next.activeProfile = null
        } else {
          const wanted = String(patch.activeProfile).trim()
          if (!profiles[wanted]) throw new Error(`image backend profile "${wanted}" does not exist`)
          next.activeProfile = wanted
        }
      }
    }

    if (patch.roles && typeof patch.roles === 'object' && !Array.isArray(patch.roles)) {
      for (const roleKey of BACKEND_ROLES) {
        if (patch.roles[roleKey] === undefined) continue
        const rawTarget = patch.roles[roleKey]
        if (rawTarget === null || String(rawTarget).trim() === '') {
          nextRoles[roleKey] = null
        } else {
          const targetName = String(rawTarget).trim()
          if (targetName !== DEFAULT_PROFILE_KEY && !profiles[targetName]) {
            throw new Error(`image backend profile "${targetName}" does not exist for role "${roleKey}"`)
          }
          nextRoles[roleKey] = targetName
        }
      }
      next.roles = nextRoles
    }

    const dir = dirname(file)
    await mkdir(dir, { recursive: true, mode: 0o700 })
    const temp = `${file}.${randomUUID()}.tmp`
    await writeFile(temp, `${JSON.stringify(next, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
    try { await chmod(temp, 0o600) } catch { /* best effort on non-POSIX */ }
    await rename(temp, file)
  })
  return publicImageConfig(pluginConfig)
}

/**
 * Strip trailing slashes and redundant OpenAI image path suffixes so both
 * standard `/v1` URLs and `dsh-phalanx` gateway URLs join cleanly.
 */
export function normalizeOpenAiBaseUrl(baseUrl) {
  return cleanString(baseUrl)
    .replace(/\/+$/, '')
    .replace(/\/images\/(?:generations|edits)$/i, '')
}

async function probeBearerModels(baseUrl, apiKey, signal) {
  const base = normalizeOpenAiBaseUrl(baseUrl)
  const res = await fetch(`${base}/models`, {
    method: 'GET',
    headers: { authorization: `Bearer ${apiKey}` },
    signal,
  })
  return { base, res }
}

/** Run a lightweight non-destructive connectivity/auth probe against an Image Backend. */
export async function testImageBackend(pluginConfig = {}, options = {}) {
  // Never inherit an existing saved API key when probing an unsaved new profile draft.
  const baseBackend = options.isNew === true
    ? { provider: '', baseUrl: '', model: '', apiKey: '', command: null, concurrency: DEFAULT_CONCURRENCY }
    : (await resolveImageBackend(pluginConfig, options.profile ?? null)).backend
  const candidate = {
    ...baseBackend,
    ...(options.provider ? { provider: normalizeProvider(options.provider) } : {}),
    ...(options.baseUrl !== undefined && cleanString(options.baseUrl) !== '' ? { baseUrl: cleanString(options.baseUrl) } : {}),
    ...(options.model !== undefined && cleanString(options.model) !== '' ? { model: cleanString(options.model) } : {}),
    ...(typeof options.apiKey === 'string' && options.apiKey.trim() !== '' ? { apiKey: options.apiKey.trim() } : {}),
    ...(options.command ? { command: normalizeCommand(options.command) } : {}),
    ...(options.watermark !== undefined ? { watermark: options.watermark === true } : {}),
  }

  if (!IMAGE_PROVIDERS.includes(candidate.provider)) {
    return { ok: false, message: 'No Image Backend is configured yet (choose openai, ark, gemini, or command).' }
  }

  if (candidate.provider === 'command') {
    if (!candidate.command?.executable) {
      return { ok: false, message: 'Command backend requires an executable path.' }
    }
    try {
      const mode = process.platform === 'win32' ? constants.F_OK : constants.X_OK
      await access(candidate.command.executable, mode)
      return { ok: true, provider: 'command', message: `Executable "${candidate.command.executable}" is ready.` }
    } catch (error) {
      return { ok: false, provider: 'command', message: `Executable "${candidate.command.executable}" is not accessible: ${error.message}` }
    }
  }

  if (candidate.baseUrl === '' || candidate.model === '' || candidate.apiKey === '') {
    return {
      ok: false,
      provider: candidate.provider,
      message: 'Image Backend requires non-empty baseUrl, model, and apiKey.',
    }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
  timer.unref?.()
  try {
    if (candidate.provider === 'gemini') {
      const base = candidate.baseUrl.replace(/\/+$/, '')
      const url = `${base}/models/${encodeURIComponent(candidate.model)}`
      const res = await fetch(url, {
        method: 'GET',
        headers: { 'x-goog-api-key': candidate.apiKey },
        signal: controller.signal,
      })
      if (res.ok) {
        return { ok: true, provider: 'gemini', status: res.status, message: `Gemini model "${candidate.model}" is reachable.` }
      }
      const detail = (await res.text().catch(() => '')).slice(0, 200)
      return { ok: false, provider: 'gemini', status: res.status, message: `Gemini probe returned HTTP ${res.status}${detail ? `: ${detail}` : ''}` }
    }

    const { base, res } = await probeBearerModels(candidate.baseUrl, candidate.apiKey, controller.signal)
    if (candidate.provider === 'ark') {
      if (res.ok) {
        return { ok: true, provider: 'ark', status: res.status, message: `Volcengine Ark endpoint "${base}" authenticated.` }
      }
      if (res.status === 401 || res.status === 403) {
        const detail = (await res.text().catch(() => '')).slice(0, 200)
        return { ok: false, provider: 'ark', status: res.status, message: `Volcengine Ark authentication failed (HTTP ${res.status})${detail ? `: ${detail}` : ''}` }
      }
      if (res.status === 404 || res.status === 405) {
        return {
          ok: true,
          provider: 'ark',
          status: res.status,
          message: `Volcengine Ark endpoint "${base}" is reachable (HTTP ${res.status} on /models is normal for Ark endpoints; save and run a generation to verify model "${candidate.model}").`,
        }
      }
      const detail = (await res.text().catch(() => '')).slice(0, 200)
      return { ok: false, provider: 'ark', status: res.status, message: `Volcengine Ark probe returned HTTP ${res.status}${detail ? `: ${detail}` : ''}` }
    }

    // openai-compatible (including Phalanx gateway paths)
    if (res.ok) {
      return { ok: true, provider: 'openai', status: res.status, message: `OpenAI-compatible endpoint "${base}" authenticated.` }
    }
    const detail = (await res.text().catch(() => '')).slice(0, 200)
    return { ok: false, provider: 'openai', status: res.status, message: `OpenAI-compatible probe returned HTTP ${res.status}${detail ? `: ${detail}` : ''}` }
  } catch (error) {
    return { ok: false, provider: candidate.provider, message: `Connection failed: ${error.message}` }
  } finally {
    clearTimeout(timer)
  }
}
