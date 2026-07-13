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
type CheckoutRequest = Readonly<{ productId: string; requestId: string; checkoutMode: CheckoutMode }>
const getOrCreateCheckoutRequest = loadHelper<(
  current: CheckoutRequest | null,
  productId: string,
  checkoutMode: CheckoutMode,
  createRequestId: () => string,
) => CheckoutRequest>("getOrCreateCheckoutRequest")
const isTrustedWhopPurchaseUrl = loadHelper<(value: unknown) => boolean>("isTrustedWhopPurchaseUrl")

describe("Whop checkout handoff", () => {
  it("keeps independent request IDs per mode and replaces them when the product changes", () => {
    const createRequestId = vi.fn()
      .mockReturnValueOnce("request-plan-pro-local")
      .mockReturnValueOnce("request-plan-pro-crypto")
      .mockReturnValueOnce("request-tokens-10-local")

    const local = getOrCreateCheckoutRequest(null, "plan-pro", "local", createRequestId)
    const localRetry = getOrCreateCheckoutRequest(local, "plan-pro", "local", createRequestId)
    const crypto = getOrCreateCheckoutRequest(localRetry, "plan-pro", "crypto", createRequestId)
    const cryptoRetry = getOrCreateCheckoutRequest(crypto, "plan-pro", "crypto", createRequestId)
    const nextProduct = getOrCreateCheckoutRequest(localRetry, "tokens-10", "local", createRequestId)

    expect(localRetry).toBe(local)
    expect(cryptoRetry).toBe(crypto)
    expect(crypto).toEqual({ productId: "plan-pro", requestId: "request-plan-pro-crypto", checkoutMode: "crypto" })
    expect(nextProduct).toEqual({ productId: "tokens-10", requestId: "request-tokens-10-local", checkoutMode: "local" })
    expect(createRequestId).toHaveBeenCalledTimes(3)
  })

  it("renders local and crypto checkout paths with currency-specific pricing", () => {
    expect(source).toContain('const usesUsd = item.currency === "USD"')
    expect(source).toContain('startCheckout("local")')
    expect(source).toContain('startCheckout("crypto")')
    expect(source).toContain("item.price")
    expect(source).toContain("item.usdPrice")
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
