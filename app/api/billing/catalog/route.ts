import { getChargeAmount, parseAcceptLanguage, resolveCurrency } from "@/lib/billing/pricing"
import { PAID_PRODUCT_IDS } from "@/lib/billing/products"

export const runtime = "nodejs"

export async function GET(request: Request) {
  const currency = resolveCurrency(
    request.headers.get("x-vercel-ip-country"),
    parseAcceptLanguage(request.headers.get("accept-language")),
  )

  return Response.json({
    currency,
    products: PAID_PRODUCT_IDS.map((productId) => ({
      productId,
      amount: getChargeAmount(productId, currency),
    })),
  })
}
