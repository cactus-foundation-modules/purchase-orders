import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getSessionFromCookie } from '@/lib/auth/session'
import { calendarDateIn } from '@/lib/config/timezone'
import { getSiteTimezone } from '@/lib/config/timezone.server'
import { errorResponse } from '@/lib/utils'
import { getPoAccess } from '@/modules/purchase-orders/lib/permissions'
import { getOrder } from '@/modules/purchase-orders/lib/db'
import { readBillUpload } from '@/modules/purchase-orders/lib/bill-attachment'
import { fileCreditOnOrder } from '@/modules/purchase-orders/lib/credit-note-filing'
import { CreditChoiceBody, CreditMoney } from '@/modules/purchase-orders/lib/credit-note-schema'
import { listCreditNotesForOrder, returnsAwaitingCredit } from '@/modules/purchase-orders/lib/credit-notes'
import { storeOrderDocument } from '@/modules/purchase-orders/lib/portal-upload'
import type { PoCreditableLine } from '@/modules/purchase-orders/lib/types'

type Params = { params: Promise<{ id: string }> }

// GET - the supplier's credit notes filed on this order, the returns on it
// still waiting for their credit, and the order's lines with what each cost and
// has had back already. The order screen lists the first; both places a credit
// note is filed from (the Paperwork list, and this order's own Credit notes
// card) offer the rest, so somebody can tick what it gives money back for and
// say which return it settles.
export async function GET(_request: NextRequest, { params }: Params) {
  const user = await getSessionFromCookie()
  if (!user) return errorResponse('Not authenticated', 401)
  const access = await getPoAccess(user)
  if (!access.canAccess) return errorResponse('Forbidden', 403)

  const { id } = await params
  const order = await getOrder(id)
  if (!order) return errorResponse('That purchase order is not here any more.', 404)

  const [creditNotes, awaiting] = await Promise.all([listCreditNotesForOrder(id), returnsAwaitingCredit(id)])
  const lines: PoCreditableLine[] = order.lines.map((line) => ({
    id: line.id,
    description: line.description,
    supplierSku: line.supplierSku,
    qty: line.qty,
    qtyCancelled: line.qtyCancelled,
    qtyInvoiced: line.qtyInvoiced,
    qtyReturned: line.qtyReturned,
    lineTotal: line.lineTotal,
    taxRatePercent: line.taxRatePercent,
    netCredited: line.netCredited,
    isCharge: line.isCharge,
  }))
  return NextResponse.json({ creditNotes, returnsAwaitingCredit: awaiting, currency: order.currency, lines })
}

/** A calendar day, yyyy-mm-dd, that really is one ("2026-02-30" is not). */
const CalendarDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'That date does not look right.')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`)
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  }, 'That date does not look right.')

const Fields = z.object({
  number: z.string().trim().min(1, 'Put in their credit note number: a credit cannot be filed without one.').max(120),
  creditDate: CalendarDay,
  /** Their total, as printed on it. Optional: where it is given, the lines are
   *  checked against it and a disagreement is said on the screen. */
  statedTotal: CreditMoney.optional(),
  credit: CreditChoiceBody,
})

// POST - a supplier's credit note that did not come by email: it came in the
// post, was handed over with a collection, or was downloaded from their own
// site. Typed in on the order, with the scan attached where there is one, and
// filed by exactly the code the Paperwork list uses for an emailed one - the
// same checks, the same lines, the same trip to the books.
export async function POST(request: NextRequest, { params }: Params) {
  const user = await getSessionFromCookie()
  if (!user) return errorResponse('Not authenticated', 401)
  const access = await getPoAccess(user)
  // The same hands as filing one off the Paperwork list: clerical, and money
  // owed back, which is the bills permission's business.
  if (!access.canCreate || !access.canBills) {
    return errorResponse('Filing a credit note records money owed back to you, which needs the bills permission.', 403)
  }

  const { id } = await params
  const form = await request.formData().catch(() => null)
  if (!form) return errorResponse('We could not read that.')

  let credit: unknown
  try {
    credit = JSON.parse(form.get('credit')?.toString() ?? '')
  } catch {
    return errorResponse('Tick what their credit note gives money back for.')
  }
  const parsed = Fields.safeParse({
    number: form.get('number')?.toString() ?? '',
    creditDate: form.get('creditDate')?.toString().trim() ?? '',
    statedTotal: form.get('statedTotal')?.toString().trim() || undefined,
    credit,
  })
  if (!parsed.success) return errorResponse(parsed.error.issues[0]?.message ?? 'We could not read that.')
  const fields = parsed.data

  const order = await getOrder(id)
  if (!order) return errorResponse('That purchase order is not here any more.', 404)
  if (order.status === 'DRAFT' || !order.sentAt) {
    return errorResponse('This order has not gone to the supplier yet, so there is nothing for them to credit.', 409)
  }

  // A credit note dated tomorrow is a typo, and one that would become a date in
  // the books, so it is refused here rather than found in a VAT return.
  if (fields.creditDate > calendarDateIn(new Date(), await getSiteTimezone())) {
    return errorResponse('The date on their credit note cannot be in the future.')
  }

  // The file is optional - a credit note read out over the phone has none - but
  // one that was sent is read and sniffed BEFORE anything is written, so a
  // refusal leaves the order exactly as it was.
  const file = form.get('file')
  const sent = file instanceof File && file.size > 0
  const upload = sent ? await readBillUpload(form) : null
  if (upload && !upload.ok) return errorResponse(upload.reason, upload.status)

  const filed = await fileCreditOnOrder({
    order,
    number: fields.number,
    creditDate: fields.creditDate,
    statedTotal: fields.statedTotal ?? null,
    credit: { lines: fields.credit.lines, returnId: fields.credit.returnId, reason: fields.credit.reason ?? null },
    userId: user.id,
    source: 'ADMIN',
    // Only once every check has passed, and a file that cannot be kept stops
    // the filing: here, unlike an email, there is no other copy to fall back on.
    store: async () => {
      if (!upload) return { ok: true, mediaId: null, lost: null }
      const stored = await storeOrderDocument(upload, 'credit-note', order.number, user.id)
      return stored.ok ? { ok: true, mediaId: stored.mediaId, lost: null } : { ok: false, reason: stored.reason }
    },
    attachmentNote: null,
    describe: (what) => `${what}, entered on the order${upload ? ' with their copy attached' : ''}.`,
    auditEvent: 'order.credit_note_entered',
    auditExtra: { filename: upload?.filename, by: 'USER' },
  })
  if (!filed.ok) return errorResponse(filed.reason, 409)

  return NextResponse.json({
    ok: true,
    creditNote: filed.id,
    total: filed.total,
    flag: filed.flag,
    creditNotes: await listCreditNotesForOrder(id),
  })
}
