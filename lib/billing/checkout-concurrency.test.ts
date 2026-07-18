import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

describe("checkout admission concurrency", () => {
  const source = readFileSync(join(process.cwd(), "lib", "billing", "checkout.ts"), "utf8")

  it("locks the buyer before counting and inserting active checkouts", () => {
    const transaction = source.indexOf("const reservation = await db.transaction")
    const userLock = source.indexOf('.for("update")', transaction)
    const activeCount = source.indexOf(".select({ activeCount: count() })", userLock)
    const orderInsert = source.indexOf(".insert(billingOrder)", activeCount)

    expect(transaction).toBeGreaterThanOrEqual(0)
    expect(userLock).toBeGreaterThan(transaction)
    expect(activeCount).toBeGreaterThan(userLock)
    expect(orderInsert).toBeGreaterThan(activeCount)
  })

  it("calls Whop only after the reservation transaction", () => {
    const transaction = source.indexOf("const reservation = await db.transaction")
    const transactionResultHandling = source.indexOf('if (reservation.kind === "reusable")', transaction)
    const providerCall = source.indexOf("checkoutConfigurations.create", transaction)

    expect(transactionResultHandling).toBeGreaterThan(transaction)
    expect(providerCall).toBeGreaterThan(transactionResultHandling)
  })

  it("reconciles an existing provider resource before recreating a failed checkout", () => {
    const reconciliation = source.indexOf("checkoutConfigurations.list")
    const providerCreate = source.indexOf("checkoutConfigurations.create")

    expect(reconciliation).toBeGreaterThanOrEqual(0)
    expect(providerCreate).toBeGreaterThan(reconciliation)
  })

  it("guards exact request ids and every reusable checkout query with the current policy", () => {
    const exactPolicyGuard = source.indexOf("assertCurrentCheckoutPolicy(existingRequest)")
    const exactReadyReturn = source.indexOf("return storedCheckoutResult(existingRequest)")
    const policyFilters = source.match(/eq\(billingOrder\.checkoutPolicyVersion, CURRENT_WHOP_CHECKOUT_POLICY_VERSION\)/g) ?? []

    expect(exactPolicyGuard).toBeGreaterThanOrEqual(0)
    expect(exactReadyReturn).toBeGreaterThan(exactPolicyGuard)
    expect(policyFilters).toHaveLength(3)
    expect(source).toContain("checkoutPolicyVersion: CURRENT_WHOP_CHECKOUT_POLICY_VERSION")
  })
})
