"use client"

import { useEffect, useState } from "react"
import { resolveCurrency, type Currency } from "./pricing"

export function useRegionalCurrency(countryCode?: string | null): Currency {
  const [currency, setCurrency] = useState<Currency>(() => resolveCurrency(countryCode))

  useEffect(() => {
    setCurrency(resolveCurrency(countryCode, navigator.languages?.length ? navigator.languages : [navigator.language]))
  }, [countryCode])

  return currency
}
