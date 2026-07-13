import { auth } from "@/lib/auth"
import { getBillingOrderStatus } from "@/lib/billing/orders"

export const runtime = "nodejs"

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session?.user) return Response.json({ error: "unauthorized" }, { status: 401 })

  const { id } = await params
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return Response.json({ error: "not_found" }, { status: 404 })
  }

  const order = await getBillingOrderStatus(session.user.id, id)
  if (!order) return Response.json({ error: "not_found" }, { status: 404 })
  return Response.json(order)
}
