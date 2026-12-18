import { prisma } from '@/lib/db/prisma'
import { recordAudit } from './audit'
import { extraChargeProblem, type ExtraCharge } from './credit-note-figures'
import { getOrder, setOrderStatus } from './db'
import { chargeRefusal, reopenStatus } from './lifecycle'
import { formatMoney } from './money'
import { fromPence, orderTotals, scaled } from './totals'
import type { PoOrder, PoStatus } from './types'

// A charge put on an order after it went out.
//
// A supplier who has invoiced the whole order sometimes sends a second invoice
// for something nobody ordered: a delivery charge, a surcharge they forgot. That
// money belongs on the order, so the order says what it really cost and the
// second invoice has a line to cover. It goes on as a CHARGE line (022): one of
// them, at the money before VAT, with nothing to deliver - every count of what
// has arrived treats it as here already (lib/progress.ts).
//
// Not an amendment. Nothing is sent to the supplier and no revision is filed:
// the charge is theirs, and they know about it. The order's history says who put
// it on and why.

type Tx = Pick<typeof prisma, '$executeRaw' | '$queryRaw'>

type TotalsLine = { qty: string; unitCost: string; discountPercent: string | null; taxRatePercent: string }

/** The order's header totals for this set of lines, written in the same
 *  transaction as the lines themselves. Same arithmetic as an edit. */
async function writeTotals(tx: Tx, order: PoOrder, lines: TotalsLine[], userId: string) {
  const totals = orderTotals({
    lines,
    taxMode: order.taxMode,
    discountAmount: order.discountAmount,
    carriageAmount: order.carriageAmount,
    surchargeAmount: order.surchargeAmount,
  })
  await tx.$executeRaw`
    UPDATE "po_orders" SET
      "subtotal" = ${totals.subtotal}::numeric,
      "tax_amount" = ${totals.taxAmount}::numeric,
      "total" = ${totals.total}::numeric,
      "updated_by_user_id" = ${userId},
      "updated_at" = now()
    WHERE "id" = ${order.id}
  `
  return totals
}

/**
 * What to type in as the unit cost for a charge of `net` before VAT. On an
 * order entered VAT-inclusive every unit cost has the VAT in it, so the charge
 * must too, or the order would take the VAT back out of a figure that never
 * had any.
 */
function unitCostFor(net: string, taxRatePercent: string, taxMode: PoOrder['taxMode']): string {
  if (taxMode !== 'INCLUSIVE') return fromPence(scaled(net, 2))
  const pence = scaled(net, 2)
  return fromPence(pence + Math.round((pence * Math.max(0, scaled(taxRatePercent, 2))) / 10_000))
}

export type ChargeAdded =
  | { ok: true; lineId: string; orderNumber: string; total: string; reopenedTo: PoStatus | null }
  | { ok: false; reason: string }

/**
 * Put one charge on an order: a line of one, at `net` before VAT, and the
 * order's totals to match.
 *
 * An order waiting to be closed (PENDING_CLOSE) is no longer fully invoiced
 * once it has a charge nobody has invoiced, so it goes back to where it was
 * before - received, as a rule - and comes back round to closing when the
 * invoice for the charge is in. `why` goes on the order's history.
 */
export async function addChargeLine(
  orderId: string,
  charge: ExtraCharge,
  userId: string,
  why: string | null = null,
  /** False when an invoice for the charge is being filed in the same breath:
   *  settling the order afterwards puts it where it belongs, and reopening it
   *  in between would only write a reopening nobody did into its history. */
  options: { reopen?: boolean } = {},
): Promise<ChargeAdded> {
  const order = await getOrder(orderId)
  if (!order) return { ok: false, reason: 'That purchase order is not here any more.' }
  const refused = chargeRefusal(order.status)
  if (refused) return { ok: false, reason: refused }
  const problem = extraChargeProblem(charge)
  if (problem) return { ok: false, reason: problem }

  const description = charge.description.trim()
  const net = fromPence(scaled(charge.net, 2))
  const rate = String(Number(charge.taxRatePercent))
  const unitCost = unitCostFor(net, rate, order.taxMode)
  const position = order.lines.reduce((max, line) => Math.max(max, line.position), -1) + 1

  const { lineId, totals } = await prisma.$transaction(async (tx) => {
    const lines: TotalsLine[] = [
      ...order.lines.map((line) => ({
        qty: line.qty,
        unitCost: line.unitCost,
        discountPercent: line.discountPercent,
        taxRatePercent: line.taxRatePercent,
      })),
      { qty: '1', unitCost, discountPercent: null, taxRatePercent: rate },
    ]
    const totals = await writeTotals(tx, order, lines, userId)
    const rows = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO "po_order_lines" (
        "order_id", "position", "description", "qty", "unit", "unit_cost", "tax_rate_percent",
        "line_total", "is_charge"
      ) VALUES (
        ${order.id}, ${position}, ${description}, 1, 'each', ${unitCost}::numeric, ${rate}::numeric,
        ${totals.lineTotals[lines.length - 1] ?? net}::numeric, true
      )
      RETURNING "id"
    `
    return { lineId: rows[0]!.id, totals }
  })

  await recordAudit(
    'order',
    order.id,
    'order.charge-added',
    {
      line: lineId,
      description,
      net,
      taxRatePercent: rate,
      total: totals.total,
      previousTotal: order.total,
      note: `${description} added as a charge, ${formatMoney(net, order.currency)} before VAT.${why ? ` ${why}` : ''}`,
    },
    userId,
  )

  let reopenedTo: PoStatus | null = null
  if (order.status === 'PENDING_CLOSE' && options.reopen !== false) {
    reopenedTo = reopenStatus(
      [...order.lines, { qty: '1', qtyCancelled: '0', qtyReceived: '1' }],
      order.acknowledgedAt,
    )
    await setOrderStatus(order.id, reopenedTo, { reopening: true }, userId)
    await recordAudit(
      'order',
      order.id,
      'order.reopened',
      { to: reopenedTo, reason: `A charge was added (${description}), so it has something left to invoice.` },
      userId,
    )
  }

  return { ok: true, lineId, orderNumber: order.number, total: totals.total, reopenedTo }
}

/**
 * Take a charge back off an order, where nothing has been invoiced or credited
 * against it yet: put on by mistake, or put on twice. Anything an invoice or a
 * credit note points at stays, because taking it off would leave that paperwork
 * pointing at nothing.
 */
export async function removeChargeLine(
  orderId: string,
  lineId: string,
  userId: string,
): Promise<{ ok: true; orderNumber: string } | { ok: false; reason: string }> {
  const order = await getOrder(orderId)
  if (!order) return { ok: false, reason: 'That purchase order is not here any more.' }
  const line = order.lines.find((l) => l.id === lineId)
  if (!line) return { ok: false, reason: 'That line is not on this order any more.' }
  if (!line.isCharge) return { ok: false, reason: 'Only a charge put on after the order went out can be taken off here.' }
  const refused = chargeRefusal(order.status)
  if (refused) return { ok: false, reason: refused }
  if (Number(line.qtyInvoiced) > 0) {
    return { ok: false, reason: 'That charge is on an invoice already, so it stays. Take it off the bill first.' }
  }
  if (Number(line.netCredited) > 0) {
    return { ok: false, reason: 'A credit note gives money back against that charge, so it stays.' }
  }

  const removed = await prisma.$transaction(async (tx) => {
    // Re-checked inside the write: an invoice filed against it in the meantime
    // wins, and the charge stays.
    const gone = await tx.$queryRaw<{ id: string }[]>`
      DELETE FROM "po_order_lines" l
       WHERE l."id" = ${lineId} AND l."order_id" = ${order.id} AND l."is_charge"
         AND NOT EXISTS (SELECT 1 FROM "po_bill_lines" bl WHERE bl."order_line_id" = l."id")
         AND NOT EXISTS (SELECT 1 FROM "po_credit_note_lines" cl WHERE cl."order_line_id" = l."id")
      RETURNING l."id"
    `
    if (!gone[0]) return false
    await writeTotals(
      tx,
      order,
      order.lines
        .filter((l) => l.id !== lineId)
        .map((l) => ({ qty: l.qty, unitCost: l.unitCost, discountPercent: l.discountPercent, taxRatePercent: l.taxRatePercent })),
      userId,
    )
    return true
  })
  if (!removed) return { ok: false, reason: 'That charge has just been invoiced or credited, so it stays.' }

  await recordAudit(
    'order',
    order.id,
    'order.charge-removed',
    { line: lineId, description: line.description, note: `The charge ${line.description} was taken off.` },
    userId,
  )
  return { ok: true, orderNumber: order.number }
}
