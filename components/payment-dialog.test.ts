import { readFileSync } from "node:fs"
import { join } from "node:path"
import { runInNewContext } from "node:vm"
import * as ts from "typescript"
import { describe, expect, it, vi } from "vitest"
import { getTranslation } from "../lib/i18n"

const source = readFileSync(join(process.cwd(), "components/payment-dialog.tsx"), "utf8")
const sourceFile = ts.createSourceFile("payment-dialog.tsx", source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TSX)

function loadHelper<T>(name: string): T {
  const declaration = sourceFile.statements.find(
    (statement): statement is ts.FunctionDeclaration => ts.isFunctionDeclaration(statement) && statement.name?.text === name,
  )
  if (!declaration) throw new Error(`Missing helper: ${name}`)

  const compiled = ts.transpileModule(declaration.getText(sourceFile), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const runtimeModule = { exports: {} as Record<string, unknown> }
  runInNewContext(compiled, { module: runtimeModule, exports: runtimeModule.exports, URL })
  return runtimeModule.exports[name] as T
}

type CheckoutMode = "local"
type CheckoutRequest = Readonly<{ productId: string; requestId: string; checkoutMode: CheckoutMode; language: string; autoRenew: boolean }>
const getOrCreateCheckoutRequest = loadHelper<(
  current: CheckoutRequest | null,
  productId: string,
  checkoutMode: CheckoutMode,
  language: string,
  autoRenew: boolean,
  createRequestId: () => string,
) => CheckoutRequest>("getOrCreateCheckoutRequest")
const isTrustedWhopPurchaseUrl = loadHelper<(value: unknown) => boolean>("isTrustedWhopPurchaseUrl")

describe("Whop checkout handoff", () => {
  it("keeps independent request IDs per mode and replaces them when the product changes", () => {
    const createRequestId = vi.fn()
      .mockReturnValueOnce("request-plan-pro-local")
      .mockReturnValueOnce("request-plan-pro-one-time")
      .mockReturnValueOnce("request-tokens-10-local")
      .mockReturnValueOnce("request-plan-pro-english")

    const local = getOrCreateCheckoutRequest(null, "plan-pro", "local", "ru", true, createRequestId)
    const localRetry = getOrCreateCheckoutRequest(local, "plan-pro", "local", "ru", true, createRequestId)
    const oneTime = getOrCreateCheckoutRequest(localRetry, "plan-pro", "local", "ru", false, createRequestId)
    const oneTimeRetry = getOrCreateCheckoutRequest(oneTime, "plan-pro", "local", "ru", false, createRequestId)
    const nextProduct = getOrCreateCheckoutRequest(localRetry, "tokens-10", "local", "ru", false, createRequestId)
    const changedLanguage = getOrCreateCheckoutRequest(localRetry, "plan-pro", "local", "en", true, createRequestId)

    expect(localRetry).toBe(local)
    expect(oneTimeRetry).toBe(oneTime)
    expect(oneTime).toEqual({ productId: "plan-pro", requestId: "request-plan-pro-one-time", checkoutMode: "local", language: "ru", autoRenew: false })
    expect(nextProduct).toEqual({ productId: "tokens-10", requestId: "request-tokens-10-local", checkoutMode: "local", language: "ru", autoRenew: false })
    expect(changedLanguage).toEqual({ productId: "plan-pro", requestId: "request-plan-pro-english", checkoutMode: "local", language: "en", autoRenew: true })
    expect(createRequestId).toHaveBeenCalledTimes(4)
  })

  it("redirects the checkout button directly without rendering a manual payment link", () => {
    expect(source).toContain('startCheckout("local")')
    expect(source).not.toContain('startCheckout("crypto")')
    expect(source).toContain("window.location.assign(payload.purchaseUrl)")
    expect(source).not.toContain("navigator.clipboard")
    expect(source).not.toContain("href={payload.purchaseUrl}")
    expect(source).toContain('item.kind === "plan"')
    expect(source).toContain('checked={autoRenew}')
    expect(source).toContain("item.price")
    expect(Object.fromEntries(
      (["ru", "en", "es", "de", "fr", "pt", "tr"] as const).map((lang) => [lang, getTranslation(lang, "paymentPay")]),
    )).toEqual({
      ru: "Перейти к оплате",
      en: "Continue to payment",
      es: "Continuar al pago",
      de: "Weiter zur Zahlung",
      fr: "Passer au paiement",
      pt: "Continuar para o pagamento",
      tr: "Ödemeye geç",
    })
  })

  it("does not render the removed Whop, currency, or payment-method copy", () => {
    expect(source).not.toContain('t("paymentCheckout")')
    expect(source).not.toContain('t("paymentSecure")')
    expect(source).not.toContain('t("paymentReadyLocal")')
    expect(source).not.toContain('t("paymentContinueCrypto")')
  })

  it("opens payment support with the selected product, price, and renewal context", () => {
    expect(source).toContain("<SupportLink")
    expect(source).toContain('kind: "payment"')
    expect(source).toContain("productId: item.id")
    expect(source).toContain("productName: item.name")
    expect(source).toContain("price: item.price")
    expect(source).toContain("autoRenew")
  })

  it("discards a failed checkout request so retrying uses a fresh idempotency key", () => {
    const catchBlock = source.slice(source.indexOf("} catch (checkoutError)"), source.indexOf("setLoadingMode(null)") + "setLoadingMode(null)".length)
    expect(catchBlock).toContain("checkoutRequestRef.current = null")
  })

  it.each([
    "https://whop.com/checkout/example",
    "https://checkout.whop.com/session/example?currency=USD",
  ])("allows an HTTPS Whop-owned purchase URL: %s", (url) => {
    expect(isTrustedWhopPurchaseUrl(url)).toBe(true)
  })

  it.each([
    "http://whop.com/checkout/example",
    "https://whop.com.evil.test/checkout/example",
    "https://whop.com@evil.test/checkout/example",
    "https://user:secret@whop.com/checkout/example",
    "/checkout/example",
    " https://whop.com/checkout/example",
    "not a URL",
    "",
    null,
  ])("rejects an untrusted purchase URL: %s", (url) => {
    expect(isTrustedWhopPurchaseUrl(url)).toBe(false)
  })
})
