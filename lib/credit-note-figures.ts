import { fromPence, scaled } from './totals'

// The arithmetic for paperwork that is not for a line of the order: a
// supplier's credit note, and an extra charge on an invoice (a second invoice
// on an order already fully invoiced, most often).
//
// PURE and client-safe: the Paperwork list works the figures out as somebody
// types, and the server works them out again from what was posted.

/**
 * A gross amount split into net and VAT at one rate, to the penny. The VAT is
 * what is left after the net, so the two always add back to exactly the gross
 * on the document. Null for an amount that is not a positive number.
 */
export function splitGross(
  gross: string | number | null | undefined,
  taxRatePercent: string | number | null | undefined,
): { net: string; tax: string; total: string } | null {
  if (gross === null || gross === undefined || String(gross).trim() === '' || !Number.isFinite(Number(gross))) return null
  const total = Math.abs(scaled(gross, 2))
  if (total <= 0) return null
  // Hundredths of a percent: 20% is 2000.
  const rate = Math.max(0, scaled(taxRatePercent ?? 0, 2))
  const net = Math.round((total * 10_000) / (10_000 + rate))
  return { net: fromPence(net), tax: fromPence(total - net), total: fromPence(total) }
}

/**
 * Something on an invoice that is not a line of the order: an extra charge, as
 * a person filing it from the Paperwork list describes it. Net of VAT, at the
 * order's own rate unless they say otherwise.
 */
export type ExtraCharge = { description: string; net: string; taxRatePercent: string }

/** Why an extra charge cannot go on a bill, or null when it can. */
export function extraChargeProblem(extra: ExtraCharge): string | null {
  if (!extra.description.trim()) return 'Say what the extra charge is for.'
  if (!Number.isFinite(Number(extra.net)) || scaled(extra.net, 2) <= 0) return 'Put the extra charge in as an amount, before VAT.'
  if (!Number.isFinite(Number(extra.taxRatePercent)) || Number(extra.taxRatePercent) < 0) return 'The VAT rate on the extra charge does not look right.'
  return null
}

/**
 * The number the books know a credit note by. Their own number with our order
 * number beside it: two suppliers can both number a credit note CN-1001, and
 * the books need the two kept apart.
 */
export function creditBooksNumber(theirNumber: string, orderNumber: string): string {
  return `${theirNumber.trim()} (${orderNumber})`
}

/**
 * One thing a credit note gives money back for: a line of the order (with how
 * many of it, where it is for a number of them), or something that is not on
 * the order at all (`orderLineId` null). `net` is before VAT; the VAT is at
 * the line's own rate.
 */
export type CreditLinePick = {
  orderLineId: string | null
  description: string
  qty: string | null
  net: string
  taxRatePercent: string
}

/** Why a credit line cannot go on, or null when it can. */
export function creditLineProblem(line: CreditLinePick): string | null {
  if (!line.description.trim()) return 'Say what each thing on the credit note is for.'
  if (!Number.isFinite(Number(line.net)) || scaled(line.net, 2) <= 0) return 'Put in what the credit note gives back for each thing it covers, before VAT.'
  if (line.qty !== null && (!Number.isFinite(Number(line.qty)) || Number(line.qty) <= 0)) return 'A quantity on the credit note does not look right.'
  if (!Number.isFinite(Number(line.taxRatePercent)) || Number(line.taxRatePercent) < 0) return 'A VAT rate on the credit note does not look right.'
  return null
}

/** VAT on one credit line, to the penny, at its own rate. */
export function creditLineTax(net: string, taxRatePercent: string): string {
  return fromPence(Math.round((scaled(net, 2) * Math.max(0, scaled(taxRatePercent, 2))) / 10_000))
}

/** What a credit note's lines come to: VAT line by line, as a bill does. */
export function creditTotals(lines: ReadonlyArray<Pick<CreditLinePick, 'net' | 'taxRatePercent'>>): {
  net: string
  tax: string
  total: string
} {
  let net = 0
  let tax = 0
  for (const line of lines) {
    net += scaled(line.net, 2)
    tax += scaled(creditLineTax(line.net, line.taxRatePercent), 2)
  }
  return { net: fromPence(net), tax: fromPence(tax), total: fromPence(net + tax) }
}

/**
 * What `qty` of an order line is worth before VAT, at what the order paid for
 * it: the line's own net total shared out by quantity, so a line discount and
 * an order entered VAT-inclusive both come out right without being worked out
 * a second way.
 */
export function lineNetFor(qty: string | number, line: { qty: string; lineTotal: string }): string {
  const ordered = Number(line.qty)
  if (!(ordered > 0) || !Number.isFinite(Number(qty))) return '0.00'
  return fromPence(Math.round((scaled(line.lineTotal, 2) * Number(qty)) / ordered))
}
