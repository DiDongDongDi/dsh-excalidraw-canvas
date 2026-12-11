/**
 * Pure client state helper for inline Backend Profile selectors in the Canvas
 * top AI Generate popover and Selection Floating Bar redraw/mask drawer.
 *
 * @module dsh-excalidraw-canvas/client/backend-selector
 */

export const PROVIDER_SHORT = {
  ark: 'Ark',
  gemini: 'Gemini',
  openai: 'OpenAI',
  command: 'CLI',
}

/** Infer which Backend Role handles a given UI action mode + transparent flag. */
export function inferUiBackendRole(mode, transparent = false) {
  if (mode === 'svg' || mode === 'svg_layering' || mode === 'inpaint' || mode === 'upscale' || mode === 'decompose' || mode === 'segment') {
    return 'layering'
  }
  if ((mode === 'single' || mode === 'layers') && transparent === true) {
    return 'layering'
  }
  return 'generate'
}

/** Short human-readable label for a profile key (`default` uses localized fallback). */
export function displayProfileName(profileKey, defaultLabel = 'Default') {
  if (!profileKey || profileKey === 'default') return defaultLabel
  return profileKey
}

/**
 * Compute dropdown options, auto-routed Backend Role target, effective profile,
 * and non-blocking compatibility hints for an inline Canvas backend selector.
 *
 * @param params - `{ config, mode, transparent?, selectedProfile?, defaultLabel?, autoFormatter? }`.
 */
export function computeBackendSelectorState({
  config,
  mode = 'single',
  transparent = false,
  selectedProfile = '',
  defaultLabel = 'Default',
  autoFormatter = label => `Auto · ${label}`,
} = {}) {
  const inferredRole = inferUiBackendRole(mode, transparent)
  const usesTransparentRole = (mode === 'single' || mode === 'layers') && transparent === true
  const resolvedRole = (usesTransparentRole ? config?.resolvedRoles?.transparent : null)
    ?? config?.resolvedRoles?.[inferredRole]
    ?? null
  const defaultBackend = config?.defaultBackend ?? null
  const namedProfiles = Array.isArray(config?.profiles) ? config.profiles : []

  const allEntries = []
  if (defaultBackend && defaultBackend.configured) {
    allEntries.push({
      key: 'default',
      label: defaultLabel,
      provider: defaultBackend.provider || '',
      model: defaultBackend.model || '',
    })
  }
  for (const p of namedProfiles) {
    if (!p || !p.name || p.configured === false) continue
    allEntries.push({
      key: p.name,
      label: p.name,
      provider: p.provider || '',
      model: p.model || '',
    })
  }

  const autoKey = resolvedRole?.profile || (allEntries[0]?.key ?? 'default')
  const autoEntry = allEntries.find(item => item.key === autoKey)
  const autoLabel = displayProfileName(autoKey, defaultLabel)
  const autoProvider = resolvedRole?.provider || autoEntry?.provider || ''
  const autoModel = resolvedRole?.model || autoEntry?.model || ''

  const pinnedKey = typeof selectedProfile === 'string' ? selectedProfile.trim() : ''
  const pinnedEntry = pinnedKey !== '' ? allEntries.find(item => item.key === pinnedKey) : null
  const isPinned = pinnedEntry !== null && pinnedEntry !== undefined

  const effectiveProfile = isPinned ? pinnedEntry.key : autoKey
  const effectiveLabel = isPinned ? pinnedEntry.label : autoLabel
  const effectiveProvider = isPinned ? pinnedEntry.provider : autoProvider
  const effectiveModel = isPinned ? pinnedEntry.model : autoModel

  const options = [
    {
      value: '',
      label: autoFormatter(autoLabel),
      provider: autoProvider,
      model: autoModel,
    },
    ...allEntries.map(entry => ({
      value: entry.key,
      label: entry.provider
        ? `${entry.label} (${PROVIDER_SHORT[entry.provider] || entry.provider})`
        : entry.label,
      provider: entry.provider,
      model: entry.model,
    })),
  ]

  const warnArkTransparent = transparent === true && mode === 'single' && effectiveProvider === 'ark'

  return {
    inferredRole,
    autoKey,
    autoLabel,
    effectiveProfile,
    effectiveLabel,
    effectiveProvider,
    effectiveModel,
    isPinned,
    options,
    warnArkTransparent,
  }
}
