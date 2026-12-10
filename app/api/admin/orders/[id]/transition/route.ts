import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getSessionFromCookie } from '@/lib/auth/session'
import { errorResponse } from '@/lib/utils'
import { getPoAccess } from '@/modules/purchase-orders/lib/permissions'
import { getOrder, getSupplier, setOrderStatus } from '@/modules/purchase-orders/lib/db'
import { notifyPurchaseOrderSent, shopSourceOf } from '@/modules/purchase-orders/lib/sent-hooks'
import { canSend, checkTransition, closeBlockedReason, reopenStatus, sendingApproves, TRANSITIONS } from '@/modules/purchase-orders/lib/lifecycle'
import { unsettledBillCount } from '@/modules/purchase-orders/lib/bills'
import { sendOrderCancelled, supplierRecipients } from '@/modules/purchase-orders/lib/email'
import type { PoTransition } from '@/modules/purchase-orders/lib/lifecycle'
import { holdAutoSend, personName } from '@/modules/purchase-orders/lib/auto-send-queue'
import { BEING_SENT_AUTOMATICALLY } from '@/modules/purchase-orders/lib/auto-send'
import { recordAudit } from '@/modules/purchase-orders/lib/audit'

type Params = { params: Promise<{ id: string }> }

const Body = z.object({
  transition: z.enum(Object.keys(TRANSITIONS) as [PoTransition, ...PoTransition[]]),
  note: z.string().max(2000).optional(),
})

// Every status change on an order comes through this one route: the guard is in
// lib/lifecycle.ts, the write is in lib/db.ts, and the audit line is written
// here. Nothing else in the module is allowed to set po_orders.status.
export async function POST(request: NextRequest, { params }: Params) {
  const user = await getSessionFromCookie()
  if (!user) return errorResponse('Not authenticated', 401)
  const access = await getPoAccess(user)
  if (!access.canAccess) return errorResponse('Forbidden', 403)

  const { id } = await params
  const parsed = Body.safeParse(await request.json())
  if (!parsed.success) return errorResponse(parsed.error.issues[0]?.message ?? 'Invalid input')

  const order = await getOrder(id)
  if (!order) return errorResponse('That purchase order is not here any more.', 404)

  const { transition, note } = parsed.data
  const check = checkTransition(transition, order.status, access)
  if (!check.ok) return errorResponse(check.reason, 409)

  // Approval is the one transition that can be refused on grounds other than
  // state: an order that never needed approving has nothing to approve.
  if (transition === 'submit' && !order.approvalRequired) {
    return errorResponse('This order does not need approving. Send it straight to the supplier.', 409)
  }

  // "Sent" here means "mark it as sent" - the order went out by post, by phone,
  // or over somebody's trade counter. Emailing it is the send route's job. Either
  // way it may not step over an approval the site asked for.
  if (transition === 'send') {
    const gate = canSend(order.status, order.approvalRequired)
    if (!gate.ok) return errorResponse(gate.reason, 409)
  }

  // An order sitting at "pending close" got there because a SUPPLIER said they
  // had invoiced the lot, and the invoices behind it are drafts nobody here has
  // read. Closing on their say-so is the exact thing that status exists to
  // prevent, so the button waits until every one of them has been approved or
  // voided. Nothing else on the way to CLOSED is gated: those are all somebody
  // in this building deciding, which is theirs to decide.
  if (transition === 'close') {
    const blocked = closeBlockedReason(order.status, await unsettledBillCount(id))
    if (blocked) return errorResponse(blocked, 409)
  }

  // Any move a person makes on a queued draft - submitting it, holding it,
  // cancelling it, marking it sent by hand - takes it out of the automatic
  // queue for good, ahead of the move itself so the job is never part way
  // through emailing an order that is being cancelled.
  if ((await holdAutoSend(order, personName(user))) === 'busy') return errorResponse(BEING_SENT_AUTOMATICALLY, 409)

  const to = transition === 'reopen' ? reopenStatus(order.lines, order.acknowledgedAt) : check.to

  await setOrderStatus(
    id,
    to,
    {
      reopening: transition === 'reopen',
      approvalNote: transition === 'approve' || transition === 'reject' ? (note ?? null) : undefined,
      acknowledgedNote: note ?? null,
      cancelReason: note ?? null,
      closeReason: note ?? null,
    },
    user.id,
  )

  // Marking an order as sent by hand approves it exactly as emailing it does -
  // `setOrderStatus` has just stamped whoever pressed the button - and the
  // history says so in a line of its own, ahead of the send.
  if (transition === 'send' && sendingApproves(order.status, order.approvedAt)) {
    await recordAudit('order', id, 'order.approved', { by: 'SENDING', note: 'Approved by sending it to the supplier.' }, user.id)
  }

  await recordAudit('order', id, `order.${transition}`, { from: order.status, to, note: note ?? null }, user.id)

  // Marked sent by hand is as good as emailed for the customer waiting on it:
  // the goods are ordered. The first send only - a later "mark as sent" on an
  // order that already went out is not news.
  if (transition === 'send' && !order.sentAt) {
    await notifyPurchaseOrderSent({ purchaseOrderNumber: order.number, source: shopSourceOf(order.sourceRef) })
  }

  // A supplier holding an order that has been cancelled needs telling, and
  // telling promptly - the alternative is a lorry. Best-effort and after the
  // fact: the cancellation has already happened, and undoing it because an email
  // bounced would leave the two out of step in the worst possible direction.
  // Only where the order actually went out; a cancelled draft never reached
  // anybody.
  if (transition === 'cancel' && order.sentAt) {
    const supplier = await getSupplier(order.supplierId)
    const recipients = supplierRecipients(supplier?.email ?? null, supplier?.emailCc ?? null)
    if (recipients) await sendOrderCancelled(order.supplierName, order.number, recipients, note ?? null)
  }

  return NextResponse.json({ ok: true, status: to, label: check.label })
}
