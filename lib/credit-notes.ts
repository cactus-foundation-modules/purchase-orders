import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db/prisma'
import type { PoCreditNote, PoCreditNoteLine, PoReturnAwaitingCredit } from './types'

// A supplier's credit note, stored.
//
// Filed by a person from the Paperwork list (lib/inbound-run.ts), never by the
// half-hourly job on its own. Two shapes:
//
//  - the credit a return was waiting for. The return is marked credited and
//    carries the money to the books, exactly as it always has; this row is the
//    paperwork beside it, with `return_id` set, and is never sent to the books
//    itself - that would be the same credit twice.
//  - a credit on its own: an overcharge, a price put right, a charge waived.
//    This row IS the credit, and lib/book-handoff.ts sends it to the books.

function dec(value: unknown): string {
  if (value === null || value === undefined) return '0'
  return String(value)
}

function day(value: unknown): string {
  const date = value instanceof Date ? value : new Date(String(value ?? ''))
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10)
}

export class DuplicateCreditNoteError extends Error {
  constructor(number: string) {
    super(`This supplier's credit note ${number} is already filed.`)
    this.name = 'DuplicateCreditNoteError'
  }
}

export type CreditNoteInput = {
  orderId: string
  supplierId: string
  returnId: string | null
  supplierCreditNumber: string
  booksNumber: string
  creditDate: string
  currency: string
  fxRate: string
  netAmount: string
  taxAmount: string
  total: string
  /** Their total as read off the document, where it was. */
  statedTotal: string | null
  reason: string | null
  /** What it credits. Order lines are checked to be on `orderId` as it is
   *  written: a line from some other order is refused, not filed. */
  lines: Array<{
    orderLineId: string | null
    description: string
    qty: string | null
    netAmount: string
    taxRatePercent: string
    taxAmount: string
  }>
  attachmentMediaId: string | null
  attachmentNote: string | null
}

export class CreditLineNotOnOrderError extends Error {
  constructor() {
    super('A line that credit note was ticked against is not on this order any more. Load it again and tick its lines afresh.')
    this.name = 'CreditLineNotOnOrderError'
  }
}

export class ReturnNotWaitingError extends Error {
  constructor() {
    super('That return is not waiting for a credit any more.')
    this.name = 'ReturnNotWaitingError'
  }
}

/**
 * Files one credit note - and, where it is the credit a return was waiting
 * for, marks that return credited with the same money and their number, in the
 * same transaction: never a credit note saying it settled a return that is
 * still waiting, nor a return settled by a credit note that is not filed.
 *
 * Throws DuplicateCreditNoteError when the supplier already has one under that
 * number, and ReturnNotWaitingError when the return has been settled (or sent
 * back to a draft) since the screen was drawn.
 */
export async function createCreditNote(
  input: CreditNoteInput,
  userId: string | null,
  source: 'ADMIN' | 'INBOX',
): Promise<string> {
  try {
    return await prisma.$transaction(async (tx) => {
      if (input.returnId) {
        const settled = await tx.$queryRaw<{ id: string }[]>`
          UPDATE "po_returns"
             SET "status" = 'CREDITED', "credit_received" = ${input.total}::numeric,
                 "credit_ref" = ${input.supplierCreditNumber}, "updated_at" = now()
           WHERE "id" = ${input.returnId} AND "order_id" = ${input.orderId}
             AND "status" IN ('SENT', 'CREDIT_EXPECTED')
          RETURNING "id"
        `
        if (!settled[0]) throw new ReturnNotWaitingError()
      }
      const rows = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO "po_credit_notes" (
        "order_id", "supplier_id", "return_id", "supplier_credit_number", "books_number", "credit_date",
        "currency", "fx_rate", "net_amount", "tax_amount", "total", "stated_total", "reason",
        "source", "attachment_media_id", "attachment_note", "created_by_user_id"
      ) VALUES (
        ${input.orderId}, ${input.supplierId}, ${input.returnId}, ${input.supplierCreditNumber},
        ${input.booksNumber}, ${input.creditDate}::date, ${input.currency}, ${input.fxRate}::numeric,
        ${input.netAmount}::numeric, ${input.taxAmount}::numeric,
        ${input.total}::numeric, ${input.statedTotal}::numeric, ${input.reason}, ${source}, ${input.attachmentMediaId},
        ${input.attachmentNote}, ${userId}
      )
      RETURNING "id"
    `
      const id = rows[0]!.id
      for (const [position, line] of input.lines.entries()) {
        const written = await tx.$queryRaw<{ id: string }[]>`
          INSERT INTO "po_credit_note_lines" (
            "credit_note_id", "order_line_id", "position", "description", "qty",
            "net_amount", "tax_rate_percent", "tax_amount"
          )
          SELECT ${id}, ${line.orderLineId}, ${position}, ${line.description}, ${line.qty}::numeric,
                 ${line.netAmount}::numeric, ${line.taxRatePercent}::numeric, ${line.taxAmount}::numeric
           WHERE ${line.orderLineId}::text IS NULL
              OR EXISTS (SELECT 1 FROM "po_order_lines" l WHERE l."id" = ${line.orderLineId} AND l."order_id" = ${input.orderId})
          RETURNING "id"
        `
        if (!written[0]) throw new CreditLineNotOnOrderError()
      }
      return id
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes('po_credit_notes_supplier_number_unique')) {
      throw new DuplicateCreditNoteError(input.supplierCreditNumber)
    }
    throw error
  }
}

/** The credit note a supplier already has under this number, and which order
 *  it is on. */
export async function creditNoteByNumber(
  supplierId: string,
  number: string,
): Promise<{ id: string; orderNumber: string | null } | null> {
  const rows = await prisma.$queryRaw<Record<string, unknown>[]>`
    SELECT c."id", o."number" AS "order_number"
      FROM "po_credit_notes" c
      LEFT JOIN "po_orders" o ON o."id" = c."order_id"
     WHERE c."supplier_id" = ${supplierId} AND lower(c."supplier_credit_number") = lower(${number})
     LIMIT 1
  `
  const r = rows[0]
  if (!r) return null
  return { id: r.id as string, orderNumber: (r.order_number as string | null) ?? null }
}

const SELECT_NOTE = Prisma.sql`
  SELECT c.*, t."number" AS "return_number", o."number" AS "order_number",
         m."url" AS "file_url", m."originalName" AS "file_name"
    FROM "po_credit_notes" c
    LEFT JOIN "po_returns" t ON t."id" = c."return_id"
    LEFT JOIN "po_orders" o ON o."id" = c."order_id"
    LEFT JOIN "Media" m ON m."id" = c."attachment_media_id"
`

/** A credit note's lines, with what the books need off the order line each is
 *  against: its category and VAT details. */
export type StoredCreditLine = PoCreditNoteLine & {
  categoryId: string | null
  taxRateCode: string | null
  vatTreatment: string | null
}

async function linesFor(ids: string[]): Promise<Map<string, StoredCreditLine[]>> {
  const out = new Map<string, StoredCreditLine[]>()
  if (ids.length === 0) return out
  const rows = await prisma.$queryRaw<Record<string, unknown>[]>`
    SELECT cl.*, l."category_id", l."tax_rate_code", l."vat_treatment"
      FROM "po_credit_note_lines" cl
      LEFT JOIN "po_order_lines" l ON l."id" = cl."order_line_id"
     WHERE cl."credit_note_id" = ANY(${ids}::text[])
     ORDER BY cl."position" ASC, cl."created_at" ASC
  `
  for (const r of rows) {
    const noteId = r.credit_note_id as string
    const list = out.get(noteId) ?? []
    list.push({
      id: r.id as string,
      orderLineId: (r.order_line_id as string | null) ?? null,
      description: r.description as string,
      qty: r.qty === null || r.qty === undefined ? null : dec(r.qty),
      netAmount: dec(r.net_amount),
      taxRatePercent: dec(r.tax_rate_percent),
      taxAmount: dec(r.tax_amount),
      categoryId: (r.category_id as string | null) ?? null,
      taxRateCode: (r.tax_rate_code as string | null) ?? null,
      vatTreatment: (r.vat_treatment as string | null) ?? null,
    })
    out.set(noteId, list)
  }
  return out
}

function mapNote(
  r: Record<string, unknown>,
  lines: StoredCreditLine[],
): Omit<PoCreditNote, 'lines'> & { fxRate: string; booksNumber: string; orderNumber: string | null; lines: StoredCreditLine[] } {
  return {
    id: r.id as string,
    orderId: (r.order_id as string | null) ?? null,
    orderNumber: (r.order_number as string | null) ?? null,
    supplierId: r.supplier_id as string,
    returnId: (r.return_id as string | null) ?? null,
    returnNumber: (r.return_number as string | null) ?? null,
    supplierCreditNumber: r.supplier_credit_number as string,
    booksNumber: r.books_number as string,
    creditDate: day(r.credit_date),
    currency: (r.currency as string) || 'GBP',
    fxRate: dec(r.fx_rate),
    netAmount: dec(r.net_amount),
    taxAmount: dec(r.tax_amount),
    total: dec(r.total),
    reason: (r.reason as string | null) ?? null,
    posted: r.posted === true,
    booksOutcome: r.books_outcome ?? null,
    file: r.file_url ? { url: r.file_url as string, originalName: (r.file_name as string | null) ?? null } : null,
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at ?? ''),
    lines,
    statedTotal: r.stated_total === null || r.stated_total === undefined ? null : dec(r.stated_total),
  }
}

export type StoredCreditNote = ReturnType<typeof mapNote> & { attachmentMediaId: string | null }

export async function listCreditNotesForOrder(orderId: string): Promise<PoCreditNote[]> {
  const rows = await prisma.$queryRaw<Record<string, unknown>[]>`
    ${SELECT_NOTE} WHERE c."order_id" = ${orderId} ORDER BY c."credit_date" DESC, c."created_at" DESC
  `
  const lines = await linesFor(rows.map((r) => r.id as string))
  return rows.map((r) => mapNote(r, lines.get(r.id as string) ?? []))
}

export async function getCreditNote(id: string): Promise<StoredCreditNote | null> {
  const rows = await prisma.$queryRaw<Record<string, unknown>[]>`${SELECT_NOTE} WHERE c."id" = ${id} LIMIT 1`
  const r = rows[0]
  if (!r) return null
  const lines = await linesFor([id])
  return { ...mapNote(r, lines.get(id) ?? []), attachmentMediaId: (r.attachment_media_id as string | null) ?? null }
}

/** What the books said, and whether they took it. */
export async function setCreditNoteBooksOutcome(id: string, outcome: unknown, posted: boolean): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "po_credit_notes"
       SET "books_outcome" = ${JSON.stringify(outcome ?? {})}::jsonb,
           "posted" = ${posted},
           "posted_at" = CASE WHEN ${posted} THEN now() ELSE NULL END,
           "updated_at" = now()
     WHERE "id" = ${id}
  `
}

/** Returns on an order still waiting for their credit, oldest first. */
export async function returnsAwaitingCredit(orderId: string): Promise<PoReturnAwaitingCredit[]> {
  const rows = await prisma.$queryRaw<Record<string, unknown>[]>`
    SELECT "id", "number", "credit_expected", "credit_received", "currency"
      FROM "po_returns"
     WHERE "order_id" = ${orderId} AND "status" IN ('SENT', 'CREDIT_EXPECTED')
     ORDER BY "created_at"
  `
  return rows.map((r) => ({
    id: r.id as string,
    number: r.number as string,
    creditExpected: dec(r.credit_expected),
    creditReceived: dec(r.credit_received),
    currency: (r.currency as string) || 'GBP',
  }))
}
