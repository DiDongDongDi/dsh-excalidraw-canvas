/** Default API base URLs when a provider is chosen without an explicit baseUrl. */
export const DEFAULT_BASE_URLS = {
  openai: 'https://api.openai.com/v1',
  ark: 'https://ark.cn-beijing.volces.com/api/v3',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
}

/** Default model names when a provider is chosen without an explicit model. */
export const DEFAULT_MODELS = {
  openai: 'gpt-image-2.6-flare',
  ark: 'doubao-seedream-4-5-251128',
  gemini: 'gemini-2.5-flash-image',
}
