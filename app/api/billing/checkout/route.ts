import { z } from "zod"
import { auth } from "@/lib/auth"
import { BillingCheckoutError, createCheckout, getAppBaseUrl } from "@/lib/billing/checkout"
import { CHECKOUT_MODES, PAID_PRODUCT_IDS } from "@/lib/billing/products"
import { SUPPORTED_LANGS } from "@/lib/preferences"

export const runtime = "nodejs"

const checkoutRequest = z
  .object({
    productId: z.enum(PAID_PRODUCT_IDS),
    requestId: z.string().min(8).max(128).regex(/^[A-Za-z0-9_-]+$/),
    checkoutMode: z.enum(CHECKOUT_MODES).optional().default("local"),
    language: z.enum(SUPPORTED_LANGS).optional().default("en"),
    autoRenew: z.boolean().optional().default(false),
  })
  .strict()

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session?.user) return Response.json({ error: "unauthorized" }, { status: 401 })

  let input: z.infer<typeof checkoutRequest>
  try {
    input = checkoutRequest.parse(await request.json())
  } catch {
    return Response.json({ error: "invalid_checkout_request" }, { status: 400 })
  }

  try {
    const checkout = await createCheckout({
      appBaseUrl: getAppBaseUrl(request.url),
      countryCode: request.headers.get("x-vercel-ip-country"),
      acceptLanguage: request.headers.get("accept-language"),
      autoRenew: input.autoRenew,
      checkoutMode: input.checkoutMode,
      locale: input.language,
      productId: input.productId,
      requestId: input.requestId,
      userId: session.user.id,
    })
    return Response.json(checkout)
  } catch (error) {
    if (error instanceof BillingCheckoutError) {
      return Response.json({ error: error.code }, { status: error.status })
    }
    console.error("[billing] Checkout failed", error)
    return Response.json({ error: "checkout_failed" }, { status: 500 })
  }
}
