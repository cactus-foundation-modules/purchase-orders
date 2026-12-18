import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getSessionFromCookie } from '@/lib/auth/session'
import { errorResponse } from '@/lib/utils'
import { getPoAccess } from '@/modules/purchase-orders/lib/permissions'
import { addChargeLine } from '@/modules/purchase-orders/lib/order-charges'

type Params = { params: Promise<{ id: string }> }

const Body = z.object({
  description: z.string().trim().min(1, 'Say what the charge is for.').max(200),
  net: z.string().trim().regex(/^\d{1,10}(\.\d{1,2})?$/, 'Put the charge in as an amount, before VAT.'),
  taxRatePercent: z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, 'That VAT rate does not look right.'),
  note: z.string().trim().max(500).nullable().optional(),
})

/**
 * Puts a charge on an order that has already gone out: a delivery charge, a
 * surcharge, anything the supplier invoices that nobody ordered. It becomes a
 * line of the order, so the next invoice can be filed against it. See
 * lib/order-charges.ts.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const user = await getSessionFromCookie()
  if (!user) return errorResponse('Not authenticated', 401)
  const access = await getPoAccess(user)
  if (!access.canCreate) return errorResponse('Forbidden', 403)

  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return errorResponse(parsed.error.issues[0]?.message ?? 'Invalid input')

  const { id } = await params
  const result = await addChargeLine(
    id,
    { description: parsed.data.description, net: parsed.data.net, taxRatePercent: parsed.data.taxRatePercent },
    user.id,
    parsed.data.note ?? null,
  )
  if (!result.ok) return errorResponse(result.reason, 409)
  return NextResponse.json(result)
}
