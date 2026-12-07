import { z } from 'zod'
import { prisma } from '@/lib/db/prisma'
import { isBarePublicSuffix } from './tracking-recognise'

// Purchase Orders settings, stored as one JSON column on the po_settings
// singleton row - the same shape shop uses for shp_settings. A corrupted or
// partial column falls back to defaults rather than throwing, so a bad write can
// never lock the owner out of the screen that would let them fix it.

const AddressSchema = z.object({
  line1: z.string().default(''),
  line2: z.string().default(''),
  city: z.string().default(''),
  region: z.string().default(''),
  postcode: z.string().default(''),
  country: z.string().default(''),
})

export type PoAddress = z.infer<typeof AddressSchema>

// Where goods go when the order is not being drop-shipped to a customer. Kept
// in settings rather than asked for every time, because for most sites it is the
// same yard every single order.
const ShipToSchema = z.object({
  name: z.string().default(''),
  contact: z.string().default(''),
  phone: z.string().default(''),
  address: AddressSchema.default({}),
  instructions: z.string().default(''),
})

// Who is doing the buying, as it prints at the top of a purchase order.
//
// This module is standalone, so it cannot assume a shop is installed to borrow a
// trading identity from. Every field is optional and blank falls back to the
// shop's own invoice identity where a shop IS installed - read by raw SQL, never
// imported - so nobody types their VAT number into two settings screens and then
// keeps the two in step by hand.
const OrganisationSchema = z.object({
  name: z.string().default(''),
  address: z.string().default(''),
  contactName: z.string().default(''),
  email: z.string().default(''),
  phone: z.string().default(''),
  vatNumber: z.string().default(''),
  companyNumber: z.string().default(''),
})

export type PoOrganisation = z.infer<typeof OrganisationSchema>

const WordingSchema = z.object({
  heading: z.string().default('Purchase order'),
  intro: z.string().default('Please supply the following, quoting our order number on all paperwork.'),
  terms: z.string().default(''),
  footerNote: z.string().default(''),
})

// The packing slip is a third document with a third job: it goes IN THE BOX, and
// on a drop-shipped order the person opening that box is the customer. So it
// gets its own wording, and it never carries a price or the supplier's name -
// see components/puck/po-packing-parts.tsx.
const PackingSlipWordingSchema = z.object({
  heading: z.string().default('Packing slip'),
  intro: z.string().default('Everything in this delivery is listed below. Please check it against the goods and tell us straight away if anything is missing or damaged.'),
  terms: z.string().default(''),
})

// The return note is a different document with a different job, so it gets its
// own wording rather than borrowing the order's. "Please supply the following"
// on a note about goods going back would be quite the mixed message.
const ReturnWordingSchema = z.object({
  heading: z.string().default('Returns note'),
  intro: z.string().default('The goods below are being returned to you. Please raise a credit note against our order number.'),
  terms: z.string().default(''),
})

export const PoConfigSchema = z.object({
  // Numbering. The sequence is shared; only the prefix is the owner's.
  orderNumberPrefix: z.string().default('PO-'),
  receiptNumberPrefix: z.string().default('GRN-'),
  returnNumberPrefix: z.string().default('SRN-'),
  // Despatches: what the supplier says they have SENT, which is a different
  // number series from what we booked IN.
  shipmentNumberPrefix: z.string().default('DSP-'),

  // Approval. `approvalRequired` off means no order ever waits for anybody;
  // on, an order whose total is at or above the threshold needs somebody with
  // the approve permission before it can be sent. A threshold of 0 with
  // approval on means every order needs approving, which is what a site that
  // wants two pairs of eyes on everything is asking for.
  approvalRequired: z.boolean().default(false),
  approvalThreshold: z.number().min(0).default(0),

  // Tolerances, all percentages. Over-receipt is allowed but flagged past this.
  overReceiptTolerancePercent: z.number().min(0).max(100).default(0),
  priceVarianceTolerancePercent: z.number().min(0).max(100).default(2),
  quantityVarianceTolerancePercent: z.number().min(0).max(100).default(0),

  // Whether receiving goods should change stock at all. OFF by default: plenty
  // of sites drop-ship, and plenty have no catalogue to adjust.
  stockOnReceipt: z.boolean().default(false),

  // Whether the nightly job may raise draft orders on its own.
  //
  // OFF by default, and deliberately so. Reorder levels are worth setting up
  // and reading long before anybody wants a machine acting on them at four in
  // the morning, and an update that quietly starts raising purchase orders on a
  // live site is not an update anybody would thank us for. With it off the
  // Reorder tab still works out and shows everything; the buttons still raise
  // orders; it is only the job that holds off.
  reorderAutomatic: z.boolean().default(false),

  // Whether suppliers' own price lists are kept here at all.
  //
  // OFF by default, and for the same reason the nightly reorder run is. An
  // empty catalogue prices nothing, so switching this on before a list has been
  // imported would change no order - but it would put a tab in front of
  // everybody that most sites will never fill in, and a site that buys from one
  // supplier at agreed prices is perfectly well served by the cost on the
  // product. With it on, an order line for a code the supplier's current list
  // names is drafted at THAT price rather than at whatever the catalogue's
  // cost_price says, and the Catalogues tab will say which codes have moved,
  // gone or been discontinued underneath us.
  supplierCatalogues: z.boolean().default(false),

  // Whether a paid customer order drafts its purchase orders by itself.
  //
  // OFF by default, for the third time on this schema and for the same reason
  // each time. Everything it does can already be done by pressing Raise on the
  // order, and an update that quietly starts drafting purchase orders on a live
  // site is not an update anybody would thank us for.
  //
  // It DRAFTS AND STOPS. Nothing is approved, nothing is sent, no supplier hears
  // anything, exactly as the nightly reorder run behaves. What is being
  // automated is the typing, not the buying - and that line should not be moved
  // later without somebody saying so out loud.
  autoDraftFromPaidOrders: z.boolean().default(false),

  // Whether one supplier's lines on a customer order are split into one
  // purchase order per delivery date, rather than all going on one.
  //
  // The date is the one the delivery service promised the customer at checkout
  // (`line_meta.data.ashDelivery.targetDate`). A desk due on the 9th and a chair
  // due on the 15th from the same supplier are two deliveries, and a supplier
  // reading one sheet has no way to tell which line is wanted when. With this
  // on, each date gets its own draft with that date as its "wanted by".
  //
  // OFF by default: one draft per supplier is how every install has always
  // behaved, and two sheets where there used to be one is a change somebody
  // should choose. Applies to orders raised from now on; nothing already
  // raised is touched.
  splitFromOrderByDueDate: z.boolean().default(false),

  // Whether a customer order finishing closes off the supplier's side of it.
  //
  // OFF by default, and this is the setting that APPROVES MONEY, so it is the
  // strictest of the automatic ones: when the customer's order is marked
  // Completed, every invoice on its purchase order must be a draft that the
  // match calls clean, and together they must come to exactly what the order
  // said, to the penny. Then, and only then, they are approved and the order is
  // closed. Anything else - a query, a variance, a total a penny out, a return
  // still owed - is left for a person, exactly as it is today.
  autoSettleCompletedOrders: z.boolean().default(false),

  // Whether those automatic drafts are SENT by themselves - the master switch
  // over each supplier's own (`po_suppliers.auto_send`). Both have to be on.
  //
  // OFF by default, and the line above is the one being moved, deliberately and
  // out loud: with this on, a draft nobody has read goes to a supplier who is
  // switched on, after `autoSendHoldMinutes`, exactly as if somebody had
  // pressed Send. A draft somebody changes is never sent by itself, and a draft
  // the job is not sure of - an approval it needs, a price not off the
  // supplier's list, a customer order refunded since - is left as a draft and
  // you are told why. See lib/auto-send.ts.
  autoSendEnabled: z.boolean().default(false),
  // How long a draft waits before it goes: time for a refund, a change of mind,
  // or somebody opening it and changing it. The half-hourly job adds up to half
  // an hour on top.
  autoSendHoldMinutes: z.number().int().min(0).max(10080).default(60),

  // Whether a supplier's emailed paperwork is filed by itself.
  //
  // OFF by default, for the fourth time on this schema and for the same reason
  // each time. With it on, a PDF arriving in the unified inbox from a
  // supplier's address is read on the half-hourly job, and each proforma,
  // acknowledgement or VAT invoice in it that quotes exactly one of our order
  // numbers - an order to that same supplier, at a point where that paperwork
  // makes sense - is filed on it. An invoice becomes a DRAFT bill, never
  // approved and never sent to the books. Everything else, credit notes
  // included, waits on the Paperwork list for a person. Nothing is sent to
  // anybody and no money moves. See lib/inbound-run.ts.
  inboundFilingEnabled: z.boolean().default(false),

  // Delivery tracking from email. When on, an email carrying tracking - the
  // supplier replying on the order's thread, or the carrier they booked - that
  // can be pinned to exactly one of our orders (our order number from that
  // supplier, their own reference we hold, or a parcel already on one of our
  // despatches) is recorded as that order's despatch, and later news about the
  // same parcel updates it. Matched by delivery postcode alone, it waits on the
  // Paperwork list for a person. A switch of its own rather than part of the
  // paperwork one, because it reads carriers' mail as well as suppliers', and
  // what it records can go on to reach a customer. See lib/inbound-tracking.ts.
  inboundTrackingEnabled: z.boolean().default(false),
  // Extra hosts whose tracking links are believed when a courier, rather than
  // the supplier, sends them: one per line or comma separated, a host covering
  // its subdomains. The big carriers, the Multidrop-style service and GFS are
  // believed already, as is a courier linking its own domain; anything else in
  // a stranger's email is left out and only the number kept.
  trackingLinkHosts: z
    .string()
    .max(2000)
    .refine(
      (text) => trackingLinkHostList(text).every((host) => !isBarePublicSuffix(host)),
      'List whole websites, like tracking.yourcourier.co.uk - not an ending such as co.uk or com, which would trust every site under it.',
    )
    .default(''),

  defaultShipToKind: z.enum(['WAREHOUSE', 'CUSTOMER', 'OTHER']).default('WAREHOUSE'),
  warehouse: ShipToSchema.default({}),

  baseCurrency: z.string().default('GBP'),

  // Supplier portal (built in a later release; the settings are here so the
  // whole schema and its config land in one migration).
  portalEnabled: z.boolean().default(false),
  portalTokenLifetimeDays: z.number().int().min(1).max(365).default(60),

  // Whether a supplier may put a file on the site through their own link - the
  // proforma they want paying, and the acknowledgement they send back when they
  // confirm.
  //
  // ON, because a portal that cannot take the two documents the portal exists to
  // collect is a portal nobody uses. It is still worth a switch: this is the one
  // place on the platform where somebody with no account can put bytes on the
  // site, and a business that would rather those arrived by email can say so.
  // Every file is type-sniffed and size-capped either way - see
  // lib/portal-upload.ts.
  portalUploadsEnabled: z.boolean().default(true),

  // Whether the supplier's link lets them say what they have SENT, drop by
  // drop, and take away a packing slip for each one. On: an order that arrives
  // in three lorries is an ordinary order, and the alternative is three emails.
  portalDespatchEnabled: z.boolean().default(true),

  // Whether a supplier may send their VAT invoice through their own link,
  // ticking off what it covers.
  //
  // OFF by default, unlike the other two portal switches, and the difference is
  // worth saying out loud: this one WRITES A BILL and can move an order to
  // "pending close". Everything else a supplier can do through that link is a
  // proposal or a document; this creates the record of what we owe somebody,
  // and an update that quietly starts doing that on a live site is not an
  // update anybody would thank us for. Nothing is ever approved and nothing
  // reaches the books - what arrives is a draft with their invoice attached,
  // for somebody here to read.
  portalInvoicesEnabled: z.boolean().default(false),

  // Chasing overdue orders.
  chaseEnabled: z.boolean().default(false),
  chaseAfterDays: z.number().int().min(0).max(365).default(3),
  chaseRepeatDays: z.number().int().min(0).max(365).default(7),

  organisation: OrganisationSchema.default({}),
  wording: WordingSchema.default({}),
  returnWording: ReturnWordingSchema.default({}),
  packingSlipWording: PackingSlipWordingSchema.default({}),
  pdfFilenamePrefix: z.string().default('purchase-order'),
  returnPdfFilenamePrefix: z.string().default('returns-note'),
  packingSlipFilenamePrefix: z.string().default('packing-slip'),

  // Bookkeeping category every bill line falls back to. A plain string: the
  // books may not be installed, and this module never holds a foreign key into
  // another module's tables.
  defaultCategoryId: z.string().default(''),

  // Whether approving a bill also files it in the books. On by default, because
  // a site that has installed both modules has said what it wants; off is for
  // the owner whose accountant keys purchases in from the bank instead, and who
  // would otherwise find every invoice in there twice. Nothing happens either
  // way on a site with no bookkeeping module - there is nowhere to send it.
  postApprovedBillsToBooks: z.boolean().default(true),
})

export type PoConfig = z.infer<typeof PoConfigSchema>

export const PO_CONFIG_DEFAULTS: PoConfig = PoConfigSchema.parse({})

export function parsePoConfig(raw: unknown): PoConfig {
  const result = PoConfigSchema.safeParse(raw ?? {})
  return result.success ? result.data : PO_CONFIG_DEFAULTS
}

export async function getPoConfig(): Promise<PoConfig> {
  const rows = await prisma.$queryRaw<{ config: unknown }[]>`
    SELECT "config" FROM "po_settings" WHERE "id" = 'singleton' LIMIT 1
  `
  return parsePoConfig(rows[0]?.config)
}

let cachedConfig: PoConfig | null = null
let cachedConfigAt = 0
const CACHE_TTL_MS = 5_000

export async function getPoConfigCached(): Promise<PoConfig> {
  const now = Date.now()
  if (cachedConfig && now - cachedConfigAt < CACHE_TTL_MS) return cachedConfig
  const config = await getPoConfig()
  cachedConfig = config
  cachedConfigAt = now
  return config
}

export function invalidatePoConfigCache(): void {
  cachedConfig = null
  cachedConfigAt = 0
}

/**
 * Merge-then-validate partial update.
 *
 * An upsert rather than a bare UPDATE: the singleton row is seeded by the
 * migration, but a plain "UPDATE ... WHERE id = 'singleton'" silently affects
 * zero rows if that row is ever missing - the save returns 200, looks fine, and
 * nothing persists.
 */
export async function updatePoConfig(patch: Partial<PoConfig>): Promise<PoConfig> {
  const current = await getPoConfig()
  const next = PoConfigSchema.parse({ ...current, ...patch })
  const serialised = JSON.stringify(next)
  await prisma.$executeRaw`
    INSERT INTO "po_settings" ("id", "config", "updated_at")
    VALUES ('singleton', ${serialised}::jsonb, now())
    ON CONFLICT ("id") DO UPDATE
      SET "config" = ${serialised}::jsonb, "updated_at" = now()
  `
  invalidatePoConfigCache()
  return next
}

/** The extra hosts the owner listed, as hosts. */
export function trackingLinkHostList(text: string): string[] {
  return text.split(/[\s,;]+/).map((host) => host.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter(Boolean)
}
