import { prisma } from '@/lib/db/prisma'

// Provider for the core.media-usage-providers extension point.
//
// Four kinds of file, all of them a plain Media id on a po_ table core has no
// sight of: a supplier's invoice attached to a bill, the proforma they sent
// before they would confirm an order, the acknowledgement they sent when they
// did, and the proof of payment we sent them. Without this the library would
// count every one of them as unused clutter and offer them up for a tidy.
//
// A purchase invoice is the evidence behind an expense, which HMRC expect kept
// for six years, and a proforma and its proof of payment are the evidence behind
// money that left the building before any goods did. The media clean-up is not
// allowed to be the thing that loses any of them.
//
// A fifth: the copy of a supplier's emailed document filed on an order by the
// inbox job (lib/inbound-run.ts) - one invoice cut out of their daily batch, or
// an earlier proforma a revision has since replaced on the order, which is
// still the record of what they first asked for. The email's own attachment is
// the inbox's to vouch for, not this module's.
//
// A sixth: a supplier's credit note, on the order it was filed against.
export async function purchaseOrdersMediaUsageProvider(): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ ref: string | null }[]>`
    SELECT "attachment_media_id" AS ref FROM "po_bills" WHERE "attachment_media_id" IS NOT NULL
    UNION
    SELECT "proforma_media_id" AS ref FROM "po_orders" WHERE "proforma_media_id" IS NOT NULL
    UNION
    SELECT "ack_media_id" AS ref FROM "po_orders" WHERE "ack_media_id" IS NOT NULL
    UNION
    SELECT "proforma_payment_proof_media_id" AS ref FROM "po_orders" WHERE "proforma_payment_proof_media_id" IS NOT NULL
    UNION
    SELECT "filed_media_id" AS ref FROM "po_inbound_documents" WHERE "filed_media_id" IS NOT NULL
    UNION
    SELECT "attachment_media_id" AS ref FROM "po_credit_notes" WHERE "attachment_media_id" IS NOT NULL
  `
  return rows.map((r) => r.ref).filter((r): r is string => !!r)
}
