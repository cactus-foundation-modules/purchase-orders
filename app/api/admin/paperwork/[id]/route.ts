import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getSessionFromCookie } from '@/lib/auth/session'
import { errorResponse } from '@/lib/utils'
import { getPoAccess } from '@/modules/purchase-orders/lib/permissions'
import { CreditChoiceBody, CreditMoney, CreditRate } from '@/modules/purchase-orders/lib/credit-note-schema'
import { FILEABLE_KINDS } from '@/modules/purchase-orders/lib/inbound-filing'
import { dismissPaperwork, fileManually } from '@/modules/purchase-orders/lib/inbound-run'
import { applyTrackingProposal } from '@/modules/purchase-orders/lib/inbound-tracking'

type Params = { params: Promise<{ id: string }> }

const Money = CreditMoney
const Rate = CreditRate

const Body = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('file'),
    orderId: z.string().min(1, 'Pick the purchase order it belongs on.').max(100),
    kind: z.enum(FILEABLE_KINDS),
    ref: z.string().max(120).optional(),
    // For an invoice: the lines it covers, ticked by the person filing it, and
    // anything on it that is not on the order (an extra charge). Left out, the
    // lines are everything left, or worked out from their total.
    lines: z
      .object({
        ticks: z
          .array(z.object({ lineId: z.string().min(1).max(100), qty: z.string().regex(/^\d+(\.\d{1,3})?$/) }))
          .max(500),
        withCharges: z.boolean(),
        extra: z
          .object({ description: z.string().trim().min(1, 'Say what the extra charge is for.').max(200), net: Money, taxRatePercent: Rate })
          .nullable()
          .optional(),
      })
      .refine((lines) => lines.ticks.length > 0 || Boolean(lines.extra), 'Tick at least one line it covers, or put in the extra charge.')
      .optional(),
    // For a credit note: what it gives money back for, line by line (a line of
    // the order, or something not on it), and whether it is the credit a
    // return on the order was waiting for. The order's own description and
    // VAT rate win over whatever is sent for one of its lines.
    credit: CreditChoiceBody.optional(),
  }),
  z.object({ action: z.literal('apply-tracking') }),
  z.object({ action: z.literal('not-ours') }),
  z.object({ action: z.literal('ignore') }),
])

// POST - a person's decision on one waiting document: file it on this order
// as this kind of paperwork, it is not ours, or leave it be. For delivery
// tracking matched by postcode alone, "yes, that one" records it as the
// order's despatch, exactly as a certain match would have.
//
// Filing runs exactly the code the half-hourly job runs, rules included, so a
// choice made here cannot put a proforma on a cancelled order any more than the
// machine can. It refuses with the same sentences.
export async function POST(request: NextRequest, { params }: Params) {
  const user = await getSessionFromCookie()
  if (!user) return errorResponse('Not authenticated', 401)
  const access = await getPoAccess(user)
  if (!access.canCreate) return errorResponse('Forbidden', 403)

  const { id } = await params
  const parsed = Body.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) return errorResponse(parsed.error.issues[0]?.message ?? 'Invalid input')
  const body = parsed.data

  if (body.action === 'file') {
    if (body.kind === 'invoice' && !access.canBills) {
      return errorResponse('Filing an invoice enters a bill, which needs the bills permission.', 403)
    }
    if (body.kind === 'credit-note' && !access.canBills) {
      return errorResponse('Filing a credit note records money owed back to you, which needs the bills permission.', 403)
    }
    if (body.kind === 'credit-note' && !body.credit) return errorResponse('Tick what their credit note gives money back for.')
    const result = await fileManually(
      id,
      {
        orderId: body.orderId,
        kind: body.kind,
        ref: body.ref ?? null,
        lines: body.lines ?? null,
        credit: body.credit ? { ...body.credit, reason: body.credit.reason ?? null } : null,
      },
      user.id,
    )
    if (!result.ok) return errorResponse(result.reason, 409)
    return NextResponse.json({ ok: true, orderNumber: result.orderNumber })
  }

  if (body.action === 'apply-tracking') {
    const result = await applyTrackingProposal(id, user.id)
    if (!result.ok) return errorResponse(result.reason, 409)
    return NextResponse.json({ ok: true, orderNumber: result.orderNumber })
  }

  const done = await dismissPaperwork(id, body.action, user.id)
  if (!done) return errorResponse('Somebody has already dealt with that one.', 409)
  return NextResponse.json({ ok: true })
}
