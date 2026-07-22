const RETIRED_OPENROUTER_FREE_MODEL = "meta-llama/llama-3.3-70b-instruct:free"

export function resolveOpenRouterModel(configured = process.env.OPENROUTER_MODEL): string {
  const value = configured?.trim()
  if (!value || value === RETIRED_OPENROUTER_FREE_MODEL) return "openrouter/free"
  return value
}

