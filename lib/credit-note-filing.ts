import { recordAudit } from './audit'
import { sendCreditNoteToBooks, sendReturnCreditToBooks } from './book-handoff'
import { getPoConfigCached } from './config'
import {
  creditBooksNumber,
  creditLineProblem,
  creditLineTax,
  creditTotals,
  type CreditLinePick,
} from './credit-note-figures'
import {
  CreditLineNotOnOrderError,
  DuplicateCreditNoteError,
  ReturnNotWaitingError,
  createCreditNote,
  creditNoteByNumber,
  returnsAwaitingCredit,
  type CreditNoteInput,
} from './credit-notes'
import { formatMoney } from './money'
import type { PoOrder } from './types'

// Filing one supplier credit note on one order, whichever way it arrived.
//
// Two doors lead here and they differ only in where the paper came from: the
// Paperwork list, for one that came by email (lib/inbound-run.ts), and the
// order screen's Credit notes card, for one that came by post or was handed
// over (app/api/admin/orders/[id]/credit-notes). Everything about what it
// credits, what it comes to and where the money goes is decided here, once, so
// the two can never file the same piece of paper two different ways.

/** What a person filing a credit note says about it: what it gives money back
 *  for, line by line, and whether it is the credit a return was waiting for. */
export type CreditChoice = {
  lines: CreditLinePick[]
  /** The return it is the credit for, or null for a credit on its own. */
  returnId: string | null
  reason: string | null
}

/** Puts the file in the media library, once everything else has been checked.
 *  `lost` is said on the filed note where the file could not be kept but the
 *  credit should be filed anyway; a refusal stops the filing altogether. */
export type CreditFileStore = () => Promise<
  { ok: true; mediaId: string | null; lost: string | null } | { ok: false; reason: string }
>

export type CreditFiling = {
  order: PoOrder
  /** Their credit note number, as typed or read off it. */
  number: string | null
  /** The date on it, yyyy-mm-dd. */
  creditDate: string
  /** Their total as read off it, where it was. */
  statedTotal: string | null
  credit: CreditChoice
  userId: string
  /** INBOX off the Paperwork list, ADMIN typed in on the order. */
  source: 'ADMIN' | 'INBOX'
  store: CreditFileStore
  attachmentNote: string | null
  /** Says where it came from, in the audit notes: "…, from an email from X". */
  describe: (what: string) => string
  /** The order's audit event, and anything more it should carry. */
  auditEvent: string
  auditExtra: Record<string, unknown>
}

export type CreditFiled =
  | {
      ok: true
      id: string
      mediaId: string | null
      total: string
      /** Anything worth a second look, in a sentence or two, or null. */
      flag: string | null
      /** The figures, or the file, went wrong enough to say so loudly. */
      alert: boolean
    }
  | { ok: false; reason: string }

/**
 * Checks the figures, files the credit note and its lines, settles the return
 * it is the credit for (where it is one), and hands it to the books.
 *
 * Each line is taken as the ORDER has it: its own description and VAT rate,
 * whatever the screen sent. Only the money, and how many, are the person's.
 * Refusals come back before anything is written, the file included.
 */
export async function fileCreditOnOrder(filing: CreditFiling): Promise<CreditFiled> {
  const { order, credit, userId } = filing
  const number = (filing.number ?? '').trim()
  if (!number) return { ok: false, reason: 'Put in their credit note number: a credit cannot be filed without one.' }
  if (credit.lines.length === 0) return { ok: false, reason: 'Tick what their credit note gives money back for.' }

  const byId = new Map(order.lines.map((line) => [line.id, line]))
  const lines: CreditNoteInput['lines'] = []
  const over: string[] = []
  for (const pick of credit.lines) {
    const onOrder = pick.orderLineId ? byId.get(pick.orderLineId) : null
    if (pick.orderLineId && !onOrder) {
      return { ok: false, reason: `A line ticked on that credit note is not on ${order.number} any more. Load it again.` }
    }
    const line: CreditLinePick = onOrder
      ? { ...pick, description: onOrder.description, taxRatePercent: onOrder.taxRatePercent }
      : pick
    const problem = creditLineProblem(line)
    if (problem) return { ok: false, reason: problem }
    const net = Number(line.net).toFixed(2)
    lines.push({
      orderLineId: line.orderLineId,
      description: line.description.trim(),
      qty: line.qty === null ? null : String(Number(line.qty)),
      netAmount: net,
      taxRatePercent: String(Number(line.taxRatePercent)),
      taxAmount: creditLineTax(net, line.taxRatePercent),
    })
    // More back than the order paid for the line: possible (a goodwill
    // credit), but worth a second look before anybody relies on it.
    if (onOrder && Number(onOrder.netCredited) + Number(net) > Number(onOrder.lineTotal) + 0.005) {
      over.push(onOrder.description)
    }
  }
  const figures = creditTotals(lines.map((line) => ({ net: line.netAmount, taxRatePercent: line.taxRatePercent })))

  const existing = await creditNoteByNumber(order.supplierId, number)
  if (existing) {
    return { ok: false, reason: `Their credit note ${number} is already filed${existing.orderNumber ? `, on ${existing.orderNumber}` : ''}.` }
  }
  const waiting = credit.returnId ? (await returnsAwaitingCredit(order.id)).find((r) => r.id === credit.returnId) : null
  if (credit.returnId && !waiting) return { ok: false, reason: 'That return is not waiting for a credit any more.' }

  const stored = await filing.store()
  if (!stored.ok) return { ok: false, reason: stored.reason }

  const short =
    waiting && Math.abs(Number(figures.total) - Number(waiting.creditExpected)) >= 0.005
      ? `Their credit note comes to ${formatMoney(figures.total, order.currency)}; return ${waiting.number} was waiting for ${formatMoney(waiting.creditExpected, order.currency)}.`
      : null
  const statedTotal = filing.statedTotal
  const disagrees =
    statedTotal !== null && Math.abs(Number(statedTotal) - Number(figures.total)) > 0.025
      ? `The lines ticked come to ${formatMoney(figures.total, order.currency)}, but their credit note says ${formatMoney(statedTotal, order.currency)}.`
      : null
  const overCredited = over.length ? `It gives back more than ${order.number} paid for ${over.join(', ')}.` : null

  let id: string
  try {
    id = await createCreditNote(
      {
        orderId: order.id,
        supplierId: order.supplierId,
        returnId: waiting?.id ?? null,
        supplierCreditNumber: number,
        booksNumber: creditBooksNumber(number, order.number),
        creditDate: filing.creditDate,
        currency: order.currency,
        fxRate: order.fxRate,
        netAmount: figures.net,
        taxAmount: figures.tax,
        total: figures.total,
        statedTotal,
        reason: credit.reason?.trim() || null,
        lines,
        attachmentMediaId: stored.mediaId,
        attachmentNote: filing.attachmentNote,
      },
      userId,
      filing.source,
    )
  } catch (error) {
    if (
      error instanceof DuplicateCreditNoteError ||
      error instanceof ReturnNotWaitingError ||
      error instanceof CreditLineNotOnOrderError
    ) {
      return { ok: false, reason: error.message }
    }
    throw error
  }

  const what = `Their credit note ${number} for ${formatMoney(figures.total, order.currency)}`
  if (waiting) {
    await recordAudit(
      'return',
      waiting.id,
      'return.credited',
      {
        to: 'CREDITED',
        creditReceived: figures.total,
        creditRef: number,
        creditNote: id,
        note: filing.describe(`${what} filed`),
      },
      userId,
    )
  }
  await recordAudit(
    'order',
    order.id,
    filing.auditEvent,
    {
      ...filing.auditExtra,
      creditNote: id,
      total: figures.total,
      return: waiting?.number,
      note: filing.describe(waiting ? `${what} filed as the credit for return ${waiting.number}` : `${what} filed`),
    },
    userId,
  )

  // To the books last, and never failing the filing: the credit note is filed
  // whatever the books say, and the order screen offers to send it again.
  const config = await getPoConfigCached()
  if (config.postApprovedBillsToBooks) {
    if (waiting) await sendReturnCreditToBooks(waiting.id)
    else await sendCreditNoteToBooks(id)
  }

  return {
    ok: true,
    id,
    mediaId: stored.mediaId,
    total: figures.total,
    flag: [disagrees, short, overCredited, stored.lost].filter(Boolean).join(' ') || null,
    alert: stored.lost !== null || disagrees !== null,
  }
}
