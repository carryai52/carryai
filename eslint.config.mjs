import { defineConfig, globalIgnores } from "eslint/config"
import nextCoreWebVitals from "eslint-config-next/core-web-vitals"
import nextTypescript from "eslint-config-next/typescript"

export default defineConfig([
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      // These effects intentionally hydrate browser-only state or subscribe to
      // imperative third-party widgets after the first client render.
      "react-hooks/set-state-in-effect": "off",
    },
  },
  globalIgnores([".next/**", ".vercel/**", "node_modules/**", "next-env.d.ts"]),
])
