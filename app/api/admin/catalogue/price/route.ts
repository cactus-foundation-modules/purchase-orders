import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getSessionFromCookie } from '@/lib/auth/session'
import { errorResponse } from '@/lib/utils'
import { getPoAccess } from '@/modules/purchase-orders/lib/permissions'
import { priceHandLines } from '@/modules/purchase-orders/lib/hand-pricing'

// Prices the lines of an order being typed in by hand: each code against the
// supplier's own price lists, and the supplier's surcharge over the lot. The
// editor asks whenever a code, a quantity, a cost or the carriage changes.
const body = z.object({
  supplierId: z.string().min(1),
  carriageAmount: z.string().max(32).default('0'),
  lines: z
    .array(
      z.object({
        code: z.string().max(200).default(''),
        qty: z.string().max(32).default('0'),
        unitCost: z.string().max(32).default('0'),
      }),
    )
    .max(500),
})

export async function POST(request: NextRequest) {
  const user = await getSessionFromCookie()
  if (!user) return errorResponse('Not authenticated', 401)
  const access = await getPoAccess(user)
  if (!access.canAccess) return errorResponse('Forbidden', 403)

  const parsed = body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return errorResponse('Bad request', 400)

  const { supplierId, carriageAmount, lines } = parsed.data
  return NextResponse.json(await priceHandLines(supplierId, lines, carriageAmount))
}
