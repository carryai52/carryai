import { readFileSync } from "node:fs"
import { join } from "node:path"
import { runInNewContext } from "node:vm"
import * as ts from "typescript"
import { describe, expect, it, vi } from "vitest"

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

type CheckoutMode = "local" | "crypto"
type CheckoutRequest = Readonly<{ productId: string; requestId: string; checkoutMode: CheckoutMode; autoRenew: boolean }>
const getOrCreateCheckoutRequest = loadHelper<(
  current: CheckoutRequest | null,
  productId: string,
  checkoutMode: CheckoutMode,
  autoRenew: boolean,
  createRequestId: () => string,
) => CheckoutRequest>("getOrCreateCheckoutRequest")
const isTrustedWhopPurchaseUrl = loadHelper<(value: unknown) => boolean>("isTrustedWhopPurchaseUrl")

describe("Whop checkout handoff", () => {
  it("keeps independent request IDs per mode and replaces them when the product changes", () => {
    const createRequestId = vi.fn()
      .mockReturnValueOnce("request-plan-pro-local")
      .mockReturnValueOnce("request-plan-pro-crypto")
      .mockReturnValueOnce("request-tokens-10-local")

    const local = getOrCreateCheckoutRequest(null, "plan-pro", "local", true, createRequestId)
    const localRetry = getOrCreateCheckoutRequest(local, "plan-pro", "local", true, createRequestId)
    const oneTime = getOrCreateCheckoutRequest(localRetry, "plan-pro", "local", false, createRequestId)
    const oneTimeRetry = getOrCreateCheckoutRequest(oneTime, "plan-pro", "local", false, createRequestId)
    const nextProduct = getOrCreateCheckoutRequest(localRetry, "tokens-10", "local", false, createRequestId)

    expect(localRetry).toBe(local)
    expect(oneTimeRetry).toBe(oneTime)
    expect(oneTime).toEqual({ productId: "plan-pro", requestId: "request-plan-pro-crypto", checkoutMode: "local", autoRenew: false })
    expect(nextProduct).toEqual({ productId: "tokens-10", requestId: "request-tokens-10-local", checkoutMode: "local", autoRenew: false })
    expect(createRequestId).toHaveBeenCalledTimes(3)
  })

  it("renders one checkout button and an opt-in renewal control only for plans", () => {
    expect(source).toContain('startCheckout("local")')
    expect(source).not.toContain('startCheckout("crypto")')
    expect(source).toContain('item.kind === "plan"')
    expect(source).toContain('checked={autoRenew}')
    expect(source).toContain("item.price")
  })

  it("does not render the removed Whop, currency, or payment-method copy", () => {
    expect(source).not.toContain('t("paymentCheckout")')
    expect(source).not.toContain('t("paymentSecure")')
    expect(source).not.toContain('t("paymentReadyLocal")')
    expect(source).not.toContain('t("paymentContinueCrypto")')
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
