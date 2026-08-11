/**
 * pg-connection-string 2.14 currently treats require/verify-ca as verify-full
 * and warns that the aliases will change in a future major. Make the strict
 * behavior explicit without ever opting into no-verify/libpq compatibility.
 */
export function strictDatabaseConnectionString(value: string | undefined): string | undefined {
  if (!value) return value
  try {
    const url = new URL(value)
    if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") return value
    const mode = url.searchParams.get("sslmode")
    if (mode === "prefer" || mode === "require" || mode === "verify-ca") {
      url.searchParams.delete("uselibpqcompat")
      url.searchParams.set("sslmode", "verify-full")
      return url.toString()
    }
    return value
  } catch {
    return value
  }
}
