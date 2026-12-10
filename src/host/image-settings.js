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
export const IMAGE_PROVIDERS = ['openai', 'gemini', 'command']

/** Default API base URLs when a provider is chosen without an explicit baseUrl. */
export const DEFAULT_BASE_URLS = {
  openai: 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
}

/** Default model names when a provider is chosen without an explicit model. */
export const DEFAULT_MODELS = {
  openai: 'gpt-image-1',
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
  return { provider, baseUrl, model, apiKey, command, concurrency }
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

/**
 * Resolve the active Image Backend fresh from disk on every call.
 * Precedence: `$DSH_HOME` JSON file > plugin `Config` > environment variables.
 *
 * @param pluginConfig - resolved DSH plugin config.
 * @param profileOverride - optional named profile to select for this call.
 */
export async function resolveImageBackend(pluginConfig = {}, profileOverride = null) {
  const file = settingsFilePath()
  const raw = await readRawSettingsFile(file)
  const rawProfiles = raw?.profiles && typeof raw.profiles === 'object' && !Array.isArray(raw.profiles)
    ? raw.profiles
    : {}
  const fileConcurrency = clampConcurrency(raw?.concurrency ?? pluginConfig?.imageConcurrency ?? process.env.EXCALIDRAW_IMAGE_CONCURRENCY)

  const namedProfiles = {}
  for (const [name, entry] of Object.entries(rawProfiles)) {
    if (typeof name === 'string' && name.trim() !== '' && entry && typeof entry === 'object') {
      namedProfiles[name] = normalizeEntry(entry, fileConcurrency)
    }
  }

  const wantedProfile = cleanString(profileOverride)
  if (wantedProfile !== '') {
    if (namedProfiles[wantedProfile]) {
      const backend = namedProfiles[wantedProfile]
      return {
        configured: isConfiguredBackend(backend),
        source: 'file',
        activeProfile: wantedProfile,
        concurrency: backend.concurrency,
        backend,
        profiles: namedProfiles,
        file,
      }
    }
    throw new Error(`image backend profile "${wantedProfile}" does not exist`)
  }

  const activeProfile = typeof raw?.activeProfile === 'string'
    && raw.activeProfile.trim() !== ''
    && namedProfiles[raw.activeProfile.trim()]
    ? raw.activeProfile.trim()
    : null

  if (activeProfile !== null || hasTopLevelBackendFields(raw)) {
    const backend = activeProfile !== null
      ? namedProfiles[activeProfile]
      : normalizeEntry(raw, fileConcurrency)
    return {
      configured: isConfiguredBackend(backend),
      source: 'file',
      activeProfile,
      concurrency: backend.concurrency,
      backend,
      profiles: namedProfiles,
      file,
    }
  }

  const fromConfig = backendFromPluginConfig(pluginConfig)
  if (fromConfig !== null) {
    return {
      configured: isConfiguredBackend(fromConfig),
      source: 'config',
      activeProfile: null,
      concurrency: fromConfig.concurrency,
      backend: fromConfig,
      profiles: namedProfiles,
      file,
    }
  }

  const fromEnv = backendFromEnv()
  if (fromEnv !== null) {
    return {
      configured: isConfiguredBackend(fromEnv),
      source: 'env',
      activeProfile: null,
      concurrency: fromEnv.concurrency,
      backend: fromEnv,
      profiles: namedProfiles,
      file,
    }
  }

  return {
    configured: false,
    source: 'none',
    activeProfile: null,
    concurrency: fileConcurrency,
    backend: { provider: '', baseUrl: '', model: '', apiKey: '', command: null, concurrency: fileConcurrency },
    profiles: namedProfiles,
    file,
  }
}

/** Browser-safe public summary of Image Backend configuration (never exposes raw secrets). */
export async function publicImageConfig(pluginConfig = {}) {
  const resolved = await resolveImageBackend(pluginConfig)
  const { backend } = resolved
  const profiles = Object.entries(resolved.profiles).map(([name, entry]) => ({
    name,
    provider: entry.provider,
    baseUrl: entry.baseUrl,
    model: entry.model,
    command: entry.command,
    concurrency: entry.concurrency,
    hasApiKey: entry.apiKey !== '',
    apiKeyPreview: maskApiKey(entry.apiKey),
  }))
  return {
    configured: resolved.configured,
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

    if (typeof patch.deleteProfile === 'string' && patch.deleteProfile.trim() !== '') {
      const target = patch.deleteProfile.trim()
      delete profiles[target]
      if (next.activeProfile === target) next.activeProfile = null
      next.profiles = profiles
    } else if (typeof patch.profileName === 'string' && patch.profileName.trim() !== '') {
      const name = patch.profileName.trim()
      profiles[name] = applyEntryPatch(profiles[name], patch)
      next.profiles = profiles
      if (patch.activate === true) next.activeProfile = name
    } else {
      // Editing top-level fields (or switching activeProfile).
      const hasFieldPatch = ['provider', 'baseUrl', 'model', 'apiKey', 'clearApiKey', 'command', 'concurrency']
        .some(key => patch[key] !== undefined)
      if (hasFieldPatch) {
        const mergedTop = applyEntryPatch(next, patch)
        Object.assign(next, mergedTop)
      }
      if (patch.activeProfile !== undefined) {
        if (patch.activeProfile === null || patch.activeProfile === '') {
          next.activeProfile = null
        } else {
          const wanted = String(patch.activeProfile).trim()
          if (!profiles[wanted]) throw new Error(`image backend profile "${wanted}" does not exist`)
          next.activeProfile = wanted
        }
      }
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

/** Run a lightweight non-destructive connectivity/auth probe against an Image Backend. */
export async function testImageBackend(pluginConfig = {}, options = {}) {
  const resolved = await resolveImageBackend(pluginConfig, options.profile ?? null)
  const candidate = {
    ...resolved.backend,
    ...(options.provider ? { provider: normalizeProvider(options.provider) } : {}),
    ...(options.baseUrl !== undefined && cleanString(options.baseUrl) !== '' ? { baseUrl: cleanString(options.baseUrl) } : {}),
    ...(options.model !== undefined && cleanString(options.model) !== '' ? { model: cleanString(options.model) } : {}),
    ...(typeof options.apiKey === 'string' && options.apiKey.trim() !== '' ? { apiKey: options.apiKey.trim() } : {}),
    ...(options.command ? { command: normalizeCommand(options.command) } : {}),
  }

  if (!IMAGE_PROVIDERS.includes(candidate.provider)) {
    return { ok: false, message: 'No Image Backend is configured yet (choose openai, gemini, or command).' }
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

    // openai-compatible (including Phalanx gateway paths)
    const base = normalizeOpenAiBaseUrl(candidate.baseUrl)
    const url = `${base}/models`
    const res = await fetch(url, {
      method: 'GET',
      headers: { authorization: `Bearer ${candidate.apiKey}` },
      signal: controller.signal,
    })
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
