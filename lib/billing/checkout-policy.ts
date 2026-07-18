export const CURRENT_WHOP_CHECKOUT_POLICY_VERSION = 2 as const

export function isCurrentWhopCheckoutPolicy(value: unknown): value is typeof CURRENT_WHOP_CHECKOUT_POLICY_VERSION {
  return value === CURRENT_WHOP_CHECKOUT_POLICY_VERSION
}
