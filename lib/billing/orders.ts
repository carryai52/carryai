import { and, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { billingOrder } from "@/lib/db/schema"
import { BILLING_PRODUCTS, isPaidProductId, type CheckoutMode, type PaidProductId } from "./products"

export interface BillingOrderStatus {
  amount: number
  autoRenew: boolean
  checkoutMode: CheckoutMode
  currency: string
  orderId: string
  productId: PaidProductId
  status: string
  tokenGrant: number
}

export async function getBillingOrderStatus(userId: string, orderId: string): Promise<BillingOrderStatus | null> {
  const [order] = await db
    .select({
      amount: billingOrder.amount,
      autoRenew: billingOrder.autoRenew,
      currency: billingOrder.currency,
      checkoutMode: billingOrder.checkoutMode,
      id: billingOrder.id,
      productId: billingOrder.productId,
      status: billingOrder.status,
    })
    .from(billingOrder)
    .where(and(eq(billingOrder.id, orderId), eq(billingOrder.userId, userId)))
    .limit(1)

  if (!order || !isPaidProductId(order.productId)) return null
  const productId = order.productId
  return {
    amount: order.amount,
    autoRenew: order.autoRenew,
    checkoutMode: order.checkoutMode as CheckoutMode,
    currency: order.currency,
    orderId: order.id,
    productId,
    status: order.status,
    tokenGrant: BILLING_PRODUCTS[productId].tokenGrant,
  }
}
