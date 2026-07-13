export function normalizedPurchaseUrl(value: string): string {
  const url = new URL(value, "https://whop.com")
  const whopHost = url.hostname === "whop.com" || url.hostname.endsWith(".whop.com")
  if (url.protocol !== "https:" || !whopHost || url.username || url.password) {
    throw new Error("Whop returned an untrusted purchase URL")
  }
  return url.toString()
}
