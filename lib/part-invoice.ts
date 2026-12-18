import { billTotals, highestTaxRate } from './billing'
import type { ExtraCharge } from './credit-note-figures'
import { scaled } from './totals'

// Which lines a part invoice covers, worked out from its total.
//
// CLIENT-SAFE: the "Enter their invoice" window runs this as a total is typed
// or read off a file, and the email filer runs it on an invoice that came in on
// its own. Same answer in both places, because it is the same function.
//
// A supplier who ships what they have and invoices it, then invoices the rest
// when it turns up weeks later, sends two invoices for one order - and neither
// comes to "everything left". The only thing the first one reliably tells us is
// its total. So: try every way of taking whole units off the lines still to be
// invoiced, price each at the ORDER's prices, and see which ones come to their
// figure. Exactly one way is an answer. None is a person's question (an extra
// charge, a price change). More than one - two lines at the same price, say - is
// also a person's question, because guessing between them is how a bill ends up
// holding the line that has not been delivered.

/** One line still to be invoiced, at the order's price and rate. */
export type PartInvoiceLine = {
  orderLineId: string
  /** What is still left to invoice on it. */
  left: number
  unitCost: string
  taxRatePercent: string
}

export type PartInvoiceTick = { lineId: string; qty: string }

export type PartInvoiceMatch =
  /** Exactly one set of lines comes to their total. `withCharges` says whether
   *  the order's carriage and surcharge are on it. */
  | { kind: 'match'; ticks: PartInvoiceTick[]; withCharges: boolean }
  /** Nothing comes to their total. */
  | { kind: 'none' }
  /** More than one set comes to it, and there is no telling which. */
  | { kind: 'ambiguous' }
  /** Too many lines and quantities to try them all. A person's job. */
  | { kind: 'too-many' }

/** How far a combination may sit from their total and still be it: a supplier
 *  who rounds VAT line by line where we round once lands a penny or two out. */
const PENNIES = 2

/** The most combinations worth trying unit by unit. An order with this many
 *  ways to split it is not one a guess should be made about. */
const MAX_COMBINATIONS = 4096

/** The most lines worth trying whole: 2^16 sets, each a handful of sums. */
const MAX_WHOLE_LINES = 16

function choicesFor(left: number): number[] {
  if (!(left > 0)) return [0]
  const whole = Math.floor(left + 1e-9)
  const choices = Array.from({ length: whole + 1 }, (_, i) => i)
  // A fractional remainder (metres of something, say) is only ever offered as
  // the whole of what is left - nobody invoices a third of a third.
  if (Math.abs(left - whole) > 1e-9) choices.push(Number(left.toFixed(3)))
  return choices
}

/** All of a line or none of it. */
function wholeChoicesFor(left: number): number[] {
  return left > 0 ? [0, Number(left.toFixed(3))] : [0]
}

type Search = { found: number[][] } | { tooMany: true }

/**
 * Every way of picking from `choices` (one entry per open line) whose bill
 * comes to the target, stopping as soon as there are two - two is already
 * "a person's call", and a third tells nobody anything more.
 */
function search(
  open: ReadonlyArray<PartInvoiceLine>,
  choices: number[][],
  target: number,
  charges: { carriageAmount: string; surchargeAmount: string },
): number[][] {
  const found: number[][] = []
  const picked = new Array<number>(open.length).fill(0)

  const walk = (index: number) => {
    if (found.length > 1) return
    if (index === open.length) {
      const chosen = open
        .map((line, i) => ({ line, qty: picked[i] ?? 0 }))
        .filter((entry) => entry.qty > 0)
        .map((entry) => ({ qty: entry.qty, unitCost: entry.line.unitCost, taxRatePercent: entry.line.taxRatePercent }))
      if (chosen.length === 0) return
      const totals = billTotals({
        lines: chosen,
        carriageAmount: charges.carriageAmount,
        carriageTaxRatePercent: highestTaxRate(chosen),
        surchargeAmount: charges.surchargeAmount,
      })
      if (Math.abs(scaled(totals.total, 2) - target) <= PENNIES) found.push([...picked])
      return
    }
    for (const qty of choices[index] ?? [0]) {
      picked[index] = qty
      walk(index + 1)
    }
  }
  walk(0)
  return found
}

function combinationsOf(choices: number[][]): number {
  return choices.reduce((product, c) => product * c.length, 1)
}

/**
 * The one set of lines their total describes, or why there is not one.
 *
 * Tried in two passes. First WHOLE lines - every line either all of what is
 * left on it or none of it - because that is how suppliers part-invoice: what
 * shipped, line by line. That pass is small (two choices a line) so it copes
 * with an order of sixteen chairs and sixteen pedestals, where trying every
 * unit of every line runs to tens of thousands of sets and used to give up.
 * Only when no whole-line set fits is it tried unit by unit, and only on an
 * order small enough for that to be sensible.
 *
 * `charges` are the order's carriage and surcharge as lib/billing.ts
 * firstInvoiceCharges hands them out: on the first invoice and no other. A
 * first invoice that leaves them off (they will be on the last one, or they
 * were waived) is tried as well, but only after the version with them on.
 */
export function matchPartInvoice(
  lines: ReadonlyArray<PartInvoiceLine>,
  stated: string | null | undefined,
  charges: { carriageAmount: string; surchargeAmount: string },
): PartInvoiceMatch {
  if (stated === null || stated === undefined || stated.trim() === '' || !Number.isFinite(Number(stated))) {
    return { kind: 'none' }
  }
  const target = Math.abs(scaled(stated, 2))
  const open = lines.filter((line) => line.left > 0)
  if (open.length === 0 || target === 0) return { kind: 'none' }

  const hasCharges = scaled(charges.carriageAmount, 2) !== 0 || scaled(charges.surchargeAmount, 2) !== 0
  const variants = (hasCharges ? [true, false] : [false]).map((withCharges) => ({
    withCharges,
    charges: withCharges ? charges : { carriageAmount: '0', surchargeAmount: '0' },
  }))

  const answer = (only: number[], withCharges: boolean): PartInvoiceMatch => ({
    kind: 'match',
    ticks: open
      .map((line, i) => ({ lineId: line.orderLineId, qty: String(only[i] ?? 0) }))
      .filter((tick) => Number(tick.qty) > 0),
    withCharges,
  })

  // Each pass in turn, whole lines first: the first that finds exactly one set
  // is the answer, the first that finds two is a person's call.
  const whole = open.map((line) => wholeChoicesFor(line.left))
  const units = open.map((line) => choicesFor(line.left))
  const passes: Array<{ withCharges: boolean; run: () => Search }> = [
    ...(open.length <= MAX_WHOLE_LINES
      ? variants.map((v) => ({ withCharges: v.withCharges, run: (): Search => ({ found: search(open, whole, target, v.charges) }) }))
      : []),
    ...variants.map((v) => ({
      withCharges: v.withCharges,
      run: (): Search =>
        combinationsOf(units) > MAX_COMBINATIONS ? { tooMany: true } : { found: search(open, units, target, v.charges) },
    })),
  ]

  let tooMany = false
  for (const pass of passes) {
    const result = pass.run()
    if ('tooMany' in result) {
      tooMany = true
      continue
    }
    if (result.found.length > 1) return { kind: 'ambiguous' }
    const only = result.found[0]
    if (only) return answer(only, pass.withCharges)
  }
  return tooMany ? { kind: 'too-many' } : { kind: 'none' }
}

/** The one line on the bill and the order's history saying a part invoice was
 *  taken as one, and what it was taken to cover. */
export function partInvoiceNote(
  orderNumber: string,
  lines: ReadonlyArray<{ orderLineId: string; description: string }>,
  ticks: ReadonlyArray<PartInvoiceTick>,
  /** 'matched' when their total gave the lines away, 'ticked' when a person said. */
  how: 'matched' | 'ticked' = 'matched',
): string {
  const names = new Map(lines.map((line) => [line.orderLineId, line.description]))
  const covered = ticks.map((tick) => `${tick.qty} x ${names.get(tick.lineId) ?? 'a line'}`).join('; ')
  const said = how === 'ticked' ? `it was filed as covering ${covered}` : `their total comes to ${covered} at the order's prices`
  return (
    `A part invoice: ${said}, so that is what this bill holds. ` +
    `The rest of ${orderNumber} stays to be invoiced, for their next invoice.`
  )
}

/** Lines a person ticked against an invoice, whether the order's carriage and
 *  surcharge go on it, and anything on it that is not a line of the order at
 *  all (an extra charge). An invoice may be nothing but the extra charge: a
 *  second invoice on an order already fully invoiced. */
export type ChosenLines = { ticks: PartInvoiceTick[]; withCharges: boolean; extra?: ExtraCharge | null }

/** Whether these ticks are every line still to invoice, in full. */
export function coversEverythingLeft(
  ticks: ReadonlyArray<PartInvoiceTick>,
  everythingLeft: ReadonlyArray<PartInvoiceTick>,
): boolean {
  const ticked = new Map(ticks.filter((tick) => Number(tick.qty) > 0).map((tick) => [tick.lineId, Number(tick.qty)]))
  if (ticked.size !== everythingLeft.length) return false
  return everythingLeft.every((left) => Math.abs((ticked.get(left.lineId) ?? 0) - Number(left.qty)) < 1e-9)
}

/**
 * Whether their total is short of ours by more than a supplier's rounding -
 * which on an invoice is nearly always a part invoice. An unreadable total is
 * not "below" anything.
 */
export function statedBelow(stated: string | null | undefined, ours: string): boolean {
  if (stated === null || stated === undefined || stated.trim() === '' || !Number.isFinite(Number(stated))) return false
  return Math.abs(scaled(stated, 2)) < Math.abs(scaled(ours, 2)) - PENNIES
}

/** What to add to "a part invoice or an extra charge?" when the lines could
 *  not be worked out, so the person knows why it is theirs to do. */
export function partInvoiceMiss(match: PartInvoiceMatch): string {
  if (match.kind === 'ambiguous') {
    return ' More than one set of lines on the order comes to their total, so which ones it covers is a person\'s call.'
  }
  if (match.kind === 'too-many') {
    return ' The order has too many lines to work out which ones it covers.'
  }
  if (match.kind === 'none') {
    return ' No set of lines on the order comes to their total at the order\'s prices.'
  }
  return ''
}
