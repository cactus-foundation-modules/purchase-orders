import type { PoAddress } from './config'

// Shared shapes. Money and quantities cross the wire as STRINGS, not numbers:
// they come out of Postgres as Prisma.Decimal and a float round-trip is how a
// penny goes missing between the order and the bill.

export const PO_STATUSES = [
  'DRAFT',
  'AWAITING_APPROVAL',
  'APPROVED',
  'SENT',
  'ACKNOWLEDGED',
  'PART_RECEIVED',
  'RECEIVED',
  'PENDING_CLOSE',
  'CLOSED',
  'CANCELLED',
  'ON_HOLD',
] as const
export type PoStatus = (typeof PO_STATUSES)[number]

export const PO_STATUS_LABELS: Record<PoStatus, string> = {
  DRAFT: 'Draft',
  AWAITING_APPROVAL: 'Awaiting approval',
  APPROVED: 'Approved',
  SENT: 'Sent',
  ACKNOWLEDGED: 'Acknowledged',
  PART_RECEIVED: 'Part received',
  RECEIVED: 'Received',
  PENDING_CLOSE: 'Pending close',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
  ON_HOLD: 'On hold',
}

export const SUPPLIER_STATUSES = ['ENABLED', 'DISABLED', 'ON_HOLD'] as const
export type SupplierStatus = (typeof SUPPLIER_STATUSES)[number]

/** How we buy from a supplier. CREDIT is an account with terms; PROFORMA means
 *  they invoice before anything is confirmed and we pay it before they will
 *  acknowledge the order. */
export const SUPPLIER_ACCOUNT_TERMS = ['CREDIT', 'PROFORMA'] as const
export type SupplierAccountTerms = (typeof SUPPLIER_ACCOUNT_TERMS)[number]

export const SUPPLIER_ACCOUNT_TERMS_LABELS: Record<SupplierAccountTerms, string> = {
  CREDIT: 'Credit account',
  PROFORMA: 'Proforma - they invoice first, we pay before they confirm',
}

export const SHIP_TO_KINDS = ['WAREHOUSE', 'CUSTOMER', 'OTHER'] as const
export type ShipToKind = (typeof SHIP_TO_KINDS)[number]

export const SOURCE_KINDS = ['MANUAL', 'FROM_ORDER', 'REORDER'] as const
export type SourceKind = (typeof SOURCE_KINDS)[number]

/** One category's per-unit rate on a supplier's sale surcharge. */
export type PoSupplierSurchargeRate = {
  id: string
  category: string
  /** Trimmed, lowercased - what matching against a catalogue item's own
   *  `category` actually uses. See `catalogueNameKey`. */
  categoryKey: string
  ratePerUnit: string
  /** Charged on every line of this category, not only lines bought under a
   *  sale code - see `surchargeFor`. */
  allLines: boolean
  /** Charged whatever the order is worth - the threshold neither waives nor
   *  caps it. */
  always: boolean
}

export type PoSupplier = {
  id: string
  name: string
  nameKey: string
  shopSupplierId: string | null
  shopSupplierName: string | null
  accountNumber: string | null
  contactName: string | null
  phone: string | null
  email: string | null
  emailCc: string | null
  /** Their accounts department, where that is a different desk from the one
   *  that takes orders - which on proforma terms it nearly always is. */
  accountsEmail: string | null
  /** Whether the "we have paid your proforma" note goes to that address instead
   *  of the ordering one. It governs that ONE email and nothing else. */
  proformaPaidToAccounts: boolean
  /** Everything bought from them goes straight to the customer. Nothing is ever
   *  booked in here, so their orders offer neither that nor despatches, and
   *  their invoices are checked against what was ordered. */
  dropships: boolean
  address: PoAddress
  currency: string
  paymentTerms: string | null
  paymentTermsDays: number | null
  /** Credit account, or proforma-before-confirmation. */
  accountTerms: SupplierAccountTerms
  leadTimeDays: number | null
  minimumOrderValue: string | null
  carriagePaidOver: string | null
  carriageCharge: string | null
  /** Net value below which a sale-surcharge line is added to an order raised
   *  off this supplier - see lib/from-order.ts `surchargeFor`. Null is "no
   *  surcharge", same convention as `carriagePaidOver`. */
  surchargeThreshold: string | null
  /** What each category of sale-coded stock costs to buy under threshold, per
   *  unit. Empty is "no rates set", which behaves as "no surcharge" even with
   *  a threshold recorded - there is nothing to charge. */
  surchargeRates: PoSupplierSurchargeRate[]
  /** Trade discount off list, as a percentage. Null is "none recorded", which
   *  is not the same as a recorded 0% - and is what stops a retail price list
   *  being imported as though it were already net. */
  discountPercent: string | null
  defaultCategoryId: string | null
  defaultVatTreatment: string | null
  defaultVatRateCode: string | null
  taxRegistrationNumber: string | null
  deliveryInstructions: string | null
  /** Shown to THIS supplier at the top of their own portal page, above the
   *  "pick what you want to tell us" line. Nowhere else - not the order
   *  document, not the packing slip, not an email. `notes` below is the
   *  opposite: internal, and never leaves this building. */
  portalNote: string | null
  /** Extra addresses or domains their emailed paperwork comes from, beyond
   *  `email` and `emailCc`. See lib/inbound-filing.ts. */
  inboundSenders: string[]
  /** Their automatic drafts are emailed to them by themselves, after the hold,
   *  while the site-wide `autoSendEnabled` is on too. See lib/auto-send.ts. */
  autoSend: boolean
  status: SupplierStatus
  notes: string | null
  orderCount: number
  /** Set when shop is installed AND the linked row is still there. */
  shopLinkLive: boolean
}

export type PoShipTo = {
  name: string
  contact: string
  phone: string
  address: PoAddress
  instructions: string
}

export type PoOrderLine = {
  id: string
  position: number
  productId: string | null
  productName: string | null
  supplierSku: string | null
  ourSku: string | null
  description: string
  qty: string
  unit: string
  unitCost: string
  discountPercent: string | null
  taxRatePercent: string
  taxRateCode: string | null
  vatTreatment: string | null
  categoryId: string | null
  lineTotal: string
  expectedDate: string | null
  qtyCancelled: string
  /** The delivery service this line has to be sent on, in the supplier's own
   *  words - "Pre-assembled delivery, expected by 12 May". It rides on the product
   *  line rather than a line of its own, so nothing counts it as outstanding. */
  serviceName: string | null
  /** What that service costs, per unit, and deliberately NOT part of the line
   *  total. It is summed across the lines into the order's carriageAmount,
   *  which is where this module has always carried delivery money. */
  serviceCost: string | null
  /** The customer order line this was bought for, on a purchase order raised
   *  off a shop order. A plain id and never a foreign key: shop's tables belong
   *  to another module, and this module holds no key into one. */
  sourceOrderItemId: string | null
  /** A charge put on after the order went out - delivery, a surcharge - with
   *  nothing to deliver. See 022. */
  isCharge: boolean
  /** Derived, never stored - see lib/progress.ts. */
  qtyReceived: string
  qtyInvoiced: string
  qtyReturned: string
  /** What credit notes have given back on this line, before VAT. */
  netCredited: string
}

export type PoOrderSummary = {
  id: string
  number: string
  revision: number
  status: PoStatus
  supplierId: string
  supplierName: string
  currency: string
  total: string
  raisedDate: string | null
  requiredByDate: string | null
  expectedDate: string | null
  lineCount: number
  createdAt: string
  /** Frozen off the supplier when the order was raised. A supplier moved onto
   *  credit next year does not rewrite what this order was waiting for. */
  proformaRequired: boolean
  /** Their invoice is with us: a filed document, or a date somebody recorded
   *  without one. Decided in lib/db.ts so no screen has to remember it is two
   *  columns. */
  proformaReceived: boolean
  proformaPaid: boolean
}

/** The customer's order a purchase order was raised for, read off the shop at
 *  arm's length. Null on a purchase order raised by hand or by a reorder, and
 *  on a site with no shop. */
export type PoCustomerOrder = {
  id: string
  number: string
  /** Shop's own status code, kept raw: this module does not own the list, and a
   *  status a newer shop adds must still show up as something. */
  status: string
}

/** Shop's order statuses as an admin reads them. Not imported from the shop -
 *  that path does not exist on an install without one - so a status this does
 *  not know falls back to its own code, lower-cased. */
export const CUSTOMER_ORDER_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pending',
  PROCESSING: 'Processing',
  PREPARING: 'Preparing',
  SHIPPED: 'Dispatched',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  REFUNDED: 'Refunded',
  PARTIALLY_REFUNDED: 'Partly refunded',
  ON_HOLD: 'On hold',
}

export function customerOrderStatusLabel(status: string): string {
  return CUSTOMER_ORDER_STATUS_LABELS[status] ?? status.toLowerCase().replace(/_/g, ' ')
}

/** An invoice on an order that nobody here has agreed to pay yet. */
export type PoUnsettledBill = {
  id: string
  status: PoBillStatus
  supplierInvoiceNumber: string
  total: string
  currency: string
  matchStatus: PoMatchStatus
  varianceCount: number
}

/** One row of the Orders tab: the order, plus what the row needs to say about
 *  the customer's order and, for one waiting to close, the invoices holding it. */
export type PoOrderListRow = PoOrderSummary & {
  customerOrder: PoCustomerOrder | null
  /** Only filled for an order at PENDING_CLOSE; empty for every other status. */
  unsettledBills: PoUnsettledBill[]
}

export type PoOrder = PoOrderSummary & {
  /** The supplier's drop-ship switch, read LIVE off the supplier rather than
   *  frozen onto the order: it changes what the order screen offers, not what
   *  the order is, and switching it on should tidy the orders already open. */
  supplierDropships: boolean
  supplierSnapshot: Record<string, unknown>
  shipToKind: ShipToKind
  shipTo: PoShipTo
  sourceKind: SourceKind
  sourceRef: Record<string, unknown> | null
  baseCurrency: string
  fxRate: string
  taxMode: 'EXCLUSIVE' | 'INCLUSIVE'
  subtotal: string
  discountAmount: string
  carriageAmount: string
  surchargeAmount: string
  taxAmount: string
  paymentTerms: string | null
  deliveryTerms: string | null
  notesSupplier: string | null
  notesInternal: string | null
  approvalRequired: boolean
  approvedByUserId: string | null
  approvedAt: string | null
  approvalNote: string | null
  sentAt: string | null
  acknowledgedAt: string | null
  acknowledgedNote: string | null
  /** Their proforma invoice, in core Media. Filed through the supplier's own
   *  link, or from the order screen. */
  proformaMediaId: string | null
  proformaRef: string | null
  proformaAmount: string | null
  proformaReceivedAt: string | null
  proformaPaidAt: string | null
  proformaPaidByUserId: string | null
  proformaPaymentRef: string | null
  /** What we sent them to prove the money left - a screenshot of the payment, or
   *  a remittance. In core Media, like the other two. */
  proformaPaymentProofMediaId: string | null
  /** When that proof travelled with the payment email. Apart from
   *  `proformaPaidAt` on purpose: paid here and proved to them are two facts. */
  proformaProofSentAt: string | null
  /** The day the money actually left (yyyy-mm-dd), typed in beside the proof.
   *  A bill against this order is dated to it when approved: a payment made
   *  before the invoice is the tax point, not the date on their VAT invoice. */
  proformaProofPaidOn: string | null
  /** Their order acknowledgement, attached when they confirmed. */
  ackMediaId: string | null
  ackRef: string | null
  cancelledAt: string | null
  cancelReason: string | null
  closedAt: string | null
  closeReason: string | null
  /** Sent by the automatic job, which approves it with nobody's name against
   *  it - the document prints "Sent automatically" instead. */
  approvedAutomatically: boolean
  /** Where it stands in the automatic queue, or null for an order never in it.
   *  See lib/auto-send.ts. */
  autoSendState: PoAutoSendState | null
  /** The sentence behind a HELD or REFUSED, or what happened to a SENT. */
  autoSendNote: string | null
  /** When a QUEUED draft becomes due, worked out from the hold in settings.
   *  Null for anything not queued. */
  autoSendDueAt: string | null
  updatedAt: string
  lines: PoOrderLine[]
}

export type PoAutoSendState = 'QUEUED' | 'SENT' | 'HELD' | 'REFUSED'

/** One earlier version of an order, as the screen lists them. The snapshot
 *  itself is deliberately not here: it is the whole document, it is only read
 *  when somebody actually asks for it, and shipping it down with the list would
 *  put ten copies of an order on the wire to draw four lines of a table. */
export type PoRevisionSummary = {
  id: string
  revision: number
  reason: string | null
  createdByUserId: string | null
  createdByName: string | null
  createdAt: string
}

export type PoAuditEntry = {
  id: string
  action: string
  detail: Record<string, unknown>
  userId: string | null
  userName: string | null
  createdAt: string
}

/** A catalogue product offered in the line editor. Empty when there is no catalogue. */
export type CatalogueProduct = {
  id: string
  name: string
  sku: string | null
  /** The supplier's own code for it, where the shop has been told one. */
  supplierSku: string | null
  supplier: string | null
  /** What the line will be drafted at. The supplier's current list price where
   *  their catalogue names this code and price lists are switched on, and the
   *  shop's own `cost_price` otherwise - see `costSource`. */
  costPrice: string | null
  costSource: PoCostSource
  /** The list that priced it, so the editor can say where the number came from
   *  rather than leaving somebody to wonder. Null unless `costSource` is
   *  CATALOGUE. */
  catalogueName: string | null
  /** True when the supplier's list carries this code but has marked it as no
   *  longer sold. Worth knowing BEFORE the order goes rather than when it is
   *  queried a week later. */
  discontinued: boolean
}

// ---------------------------------------------------------------------------
// Receiving
// ---------------------------------------------------------------------------

export type PoReceiptLine = {
  id: string
  orderLineId: string
  qtyAccepted: string
  qtyRejected: string
  rejectReason: string | null
  conditionNote: string | null
  /** Snapshotted off the order line for display, never stored here. */
  description: string
  supplierSku: string | null
  productId: string | null
  unit: string
}

/** What one delivery's stock write did, as it is shown back to whoever pressed
 *  the button. Mirrors core's InventoryAdjustmentOutcome plus the line it came
 *  from - nothing here is typed against the shop, which may not be installed. */
export type PoStockLineResult = {
  orderLineId: string
  productId: string | null
  description: string
  ok: boolean
  before: number | null
  after: number | null
  message?: string
}

export type PoStockResult = {
  /** Which module did the moving, in words: "Shop". */
  adjuster?: string
  at?: string
  byUserId?: string | null
  lines?: PoStockLineResult[]
  /** Set when the whole attempt failed rather than individual lines. */
  error?: string
}

export type PoReceiptSummary = {
  id: string
  number: string
  orderId: string
  orderNumber: string
  supplierName: string
  receivedDate: string
  deliveryNoteRef: string | null
  carrier: string | null
  receivedByUserId: string | null
  receivedByName: string | null
  stockApplied: boolean
  lineCount: number
  createdAt: string
}

export type PoReceipt = PoReceiptSummary & {
  notes: string | null
  stockAppliedAt: string | null
  stockResult: PoStockResult
  lines: PoReceiptLine[]
}

// ---------------------------------------------------------------------------
// Despatches
// ---------------------------------------------------------------------------
//
// What the SUPPLIER says they have sent. Deliberately not a receipt: a despatch
// moves no stock, closes no line and changes no status. It is the other half of
// the conversation - "this much left us on Tuesday, here is the tracking" - and
// it is what a packing slip is printed from.

// INBOX: read off an email carrying the tracking (lib/inbound-tracking.ts).
export const SHIPMENT_SOURCES = ['PORTAL', 'ADMIN', 'INBOX'] as const
export type PoShipmentSource = (typeof SHIPMENT_SOURCES)[number]

export type PoShipmentLine = {
  id: string
  orderLineId: string
  qty: string
  /** Snapshotted off the order line for display, never stored here. */
  description: string
  supplierSku: string | null
  ourSku: string | null
  productId: string | null
  unit: string
}

export type PoShipmentSummary = {
  id: string
  number: string
  orderId: string
  orderNumber: string
  supplierName: string
  despatchedDate: string
  carrier: string | null
  trackingRef: string | null
  trackingUrl: string | null
  notes: string | null
  source: PoShipmentSource
  /** The day and window the carrier gave, where an email said. 'YYYY-MM-DD'
   *  and 'HH:MM', never instants. */
  deliveryDate: string | null
  deliverySlotStart: string | null
  deliverySlotEnd: string | null
  createdAt: string
}

export type PoShipment = PoShipmentSummary & { lines: PoShipmentLine[] }

/** One of an order's lines as the despatch form offers it: what is left to send
 *  once everything already despatched is taken off. */
export type PoDespatchableLine = {
  orderLineId: string
  description: string
  supplierSku: string | null
  unit: string
  qtyOrdered: string
  qtyDespatched: string
  qtyOutstanding: string
}

// ---------------------------------------------------------------------------
// Returns and debit notes
// ---------------------------------------------------------------------------

export const RETURN_STATUSES = ['DRAFT', 'SENT', 'CREDIT_EXPECTED', 'CREDITED', 'CLOSED', 'CANCELLED'] as const
export type PoReturnStatus = (typeof RETURN_STATUSES)[number]

export const PO_RETURN_STATUS_LABELS: Record<PoReturnStatus, string> = {
  DRAFT: 'Draft',
  SENT: 'Sent',
  CREDIT_EXPECTED: 'Credit promised',
  CREDITED: 'Credited',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
}

export type PoReturnLine = {
  id: string
  orderLineId: string
  /** Which delivery these came in on, where anybody said. Null on a return
   *  raised straight off the order rather than off a delivery note. */
  receiptLineId: string | null
  qty: string
  unitCost: string
  taxRatePercent: string
  lineTotal: string
  /** Off the order line, for display - never stored twice. */
  description: string
  supplierSku: string | null
  productId: string | null
  unit: string
  /** True when the delivery these came in on was added to stock, which is the
   *  only case in which sending them back has a count to take them off. */
  stockedIn: boolean
}

export type PoReturnSummary = {
  id: string
  number: string
  orderId: string
  orderNumber: string
  supplierId: string
  supplierName: string
  status: PoReturnStatus
  reason: string | null
  raisedDate: string | null
  sentAt: string | null
  currency: string
  creditExpected: string
  creditReceived: string
  creditRef: string | null
  stockApplied: boolean
  lineCount: number
  createdByUserId: string | null
  createdByName: string | null
  createdAt: string
}

export type PoReturn = PoReturnSummary & {
  notes: string | null
  /** Base currency per 1 unit of the return's currency. '1' where nobody set one. */
  fxRate: string
  taxAmount: string
  stockAppliedAt: string | null
  stockResult: PoStockResult
  booksOutcome: Record<string, unknown>
  updatedAt: string
  lines: PoReturnLine[]
}

/** One of an order's lines as the "send something back" screen offers it: what
 *  came in, what has already gone back, and which deliveries it arrived on. */
export type PoReturnableLine = {
  orderLineId: string
  description: string
  supplierSku: string | null
  productId: string | null
  unit: string
  unitCost: string
  taxRatePercent: string
  qtyReceived: string
  qtyReturned: string
  /** The deliveries this line arrived on, newest first. */
  receipts: {
    receiptLineId: string
    receiptId: string
    receiptNumber: string
    receivedDate: string
    qtyAccepted: string
    stockApplied: boolean
  }[]
}

/** An order with something still to come, as the Receiving tab lists them. */
export type PoAwaitingOrder = {
  id: string
  number: string
  status: PoStatus
  supplierName: string
  expectedDate: string | null
  requiredByDate: string | null
  outstandingLines: number
  receiptCount: number
}

// ---------------------------------------------------------------------------
// VAT, as a bill line carries it
// ---------------------------------------------------------------------------
//
// Structurally copied from the bookkeeping module rather than imported: that
// directory does not exist at build time on a site without the books, and a
// static import would break the build there. The STRINGS have to match, because
// Stage 6 hands them straight across - so if bookkeeping ever grows a treatment,
// this list wants the same one.

export const PO_VAT_RATE_CODES = ['standard', 'reduced', 'zero', 'exempt', 'outside_scope'] as const
export type PoVatRateCode = (typeof PO_VAT_RATE_CODES)[number]

export const PO_VAT_RATE_LABELS: Record<PoVatRateCode, string> = {
  standard: 'Standard rate',
  reduced: 'Reduced rate',
  zero: 'Zero rated',
  exempt: 'Exempt',
  outside_scope: 'Outside the scope of VAT',
}

export const PO_VAT_TREATMENTS = [
  'domestic',
  'ni_eu_acquisition',
  'ni_eu_dispatch',
  'reverse_charge_services',
  'import_pva',
  'domestic_reverse_charge',
  'outside_scope',
] as const
export type PoVatTreatment = (typeof PO_VAT_TREATMENTS)[number]

export const PO_VAT_TREATMENT_LABELS: Record<PoVatTreatment, string> = {
  domestic: 'UK domestic',
  ni_eu_acquisition: 'Goods bought into Northern Ireland from the EU',
  ni_eu_dispatch: 'Goods sold from Northern Ireland to the EU',
  reverse_charge_services: 'Services bought from overseas (reverse charge)',
  import_pva: 'Imported goods (postponed VAT accounting)',
  domestic_reverse_charge: 'UK reverse charge (e.g. construction)',
  outside_scope: 'Outside the scope of VAT',
}

/** A bookkeeping category, as the bill line picker offers it. Empty on a site
 *  with no books - the column is then a plain string nobody has to fill in. */
export type PoBookCategory = {
  id: string
  code: string
  name: string
}

// ---------------------------------------------------------------------------
// Supplier bills and the three-way match
// ---------------------------------------------------------------------------

export const BILL_STATUSES = ['DRAFT', 'QUERIED', 'APPROVED', 'POSTED', 'VOID'] as const
export type PoBillStatus = (typeof BILL_STATUSES)[number]

export const PO_BILL_STATUS_LABELS: Record<PoBillStatus, string> = {
  DRAFT: 'Draft',
  QUERIED: 'Queried',
  APPROVED: 'Approved to pay',
  POSTED: 'In the books',
  VOID: 'Void',
}

/** Who filed a bill. A draft that arrived through a supplier's own link, with
 *  nobody's login behind it, is not the same object as one somebody here typed -
 *  and the screen says so before anybody approves it. INBOX is a draft written
 *  from their emailed invoice by lib/inbound-run.ts. */
export const BILL_SOURCES = ['ADMIN', 'PORTAL', 'INBOX'] as const
export type PoBillSource = (typeof BILL_SOURCES)[number]

export const MATCH_STATUSES = ['NOT_MATCHED', 'MATCHED', 'VARIANCE'] as const
export type PoMatchStatus = (typeof MATCH_STATUSES)[number]

export const PO_MATCH_STATUS_LABELS: Record<PoMatchStatus, string> = {
  NOT_MATCHED: 'Nothing to check against',
  MATCHED: 'Agrees with the order',
  VARIANCE: 'Does not agree',
}

/** What kind of disagreement one flag is about. TOTAL is the odd one out: it is
 *  about the document as a whole rather than any line of it - what the supplier
 *  says the invoice comes to, against what these lines at these prices come to. */
export const BILL_VARIANCE_KINDS = ['PRICE', 'QUANTITY', 'NOT_RECEIVED', 'NOT_ORDERED', 'TOTAL'] as const
export type PoBillVarianceKind = (typeof BILL_VARIANCE_KINDS)[number]

/** One thing the three-way match does not like. Stored on the bill as JSON, so
 *  what was queried - or what somebody approved anyway - is on the record. */
export type PoBillVariance = {
  kind: PoBillVarianceKind
  /** Null for a charge that is on the invoice and not on the order at all. */
  orderLineId: string | null
  description: string
  /** Signed, in the bill's own currency: positive means the supplier wants more. */
  amount: string
  /** One sentence a human can act on, written by lib/billing.ts. */
  message: string
}

export type PoBillLine = {
  id: string
  orderLineId: string | null
  description: string
  qty: string
  unitCost: string
  taxRatePercent: string
  taxRateCode: string | null
  vatTreatment: string | null
  categoryId: string | null
  lineTotal: string
}

export type PoBillSummary = {
  id: string
  supplierId: string
  supplierName: string
  orderId: string | null
  orderNumber: string | null
  supplierInvoiceNumber: string
  invoiceDate: string
  dueDate: string | null
  currency: string
  total: string
  /** What their own document says it comes to, where anybody has said. Null on a
   *  bill typed in off a phone call, which has no document to read. */
  statedTotal: string | null
  source: PoBillSource
  status: PoBillStatus
  matchStatus: PoMatchStatus
  varianceCount: number
  hasAttachment: boolean
  lineCount: number
  createdByUserId: string | null
  createdByName: string | null
  createdAt: string
  /** The customer's order the bill's purchase order was raised for. Only the
   *  Bills tab asks for it; every other caller leaves it off. */
  customerOrder?: PoCustomerOrder | null
}

/** The supplier's own invoice, as it was uploaded. Null when nobody attached one. */
export type PoBillAttachment = {
  mediaId: string
  url: string
  name: string
  mimeType: string
  sizeBytes: number
}

export type PoBill = PoBillSummary & {
  /** The day the bill's order was first paid up front, where it was. Approving
   *  the bill dates it to this rather than to the date on their invoice. */
  orderFirstPaidOn: string | null
  /** One line about the attached file where it is more than this invoice: the
   *  supplier's whole batch, with this invoice on page 2 of 3. */
  attachmentNote: string | null
  fxRate: string
  subtotal: string
  carriageAmount: string
  surchargeAmount: string
  taxAmount: string
  variance: PoBillVariance[]
  queryNote: string | null
  approvedByUserId: string | null
  approvedByName: string | null
  approvedAt: string | null
  postedAt: string | null
  booksOutcome: Record<string, unknown>
  attachment: PoBillAttachment | null
  updatedAt: string
  lines: PoBillLine[]
}

/** One of an order's lines as the bill screen offers it: what was ordered, what
 *  turned up, and what has already been invoiced on OTHER bills. */
export type PoBillableLine = {
  orderLineId: string
  description: string
  supplierSku: string | null
  unit: string
  unitCost: string
  taxRatePercent: string
  taxRateCode: string | null
  vatTreatment: string | null
  categoryId: string | null
  qtyOrdered: string
  qtyCancelled: string
  qtyReceived: string
  /** Across every other bill. This bill's own lines are never in here. */
  qtyInvoiced: string
  /** A charge put on after the order went out (022). */
  isCharge: boolean
}

/** The order the bill screen is billing against, and its lines. */
export type PoBillableOrder = {
  id: string
  number: string
  supplierId: string
  supplierName: string
  currency: string
  fxRate: string
  paymentTerms: string | null
  /** The order's carriage and sale surcharge, which a bill against it proposes
   *  to charge - once, on the first invoice (see the bill screens). */
  carriageAmount: string
  surchargeAmount: string
  lines: PoBillableLine[]
}

/** What the Bills tab says at the top: the money nobody has agreed to pay yet. */
export type PoBillTotals = {
  openCount: number
  openTotal: string
  queriedCount: number
  approvedCount: number
  approvedTotal: string
}

// ---------------------------------------------------------------------------
// Reordering
// ---------------------------------------------------------------------------

/** One product's reorder level, as the Reorder tab lists and edits it. */
export type PoReorderRule = {
  id: string
  productId: string
  /** Null when the product has since left the catalogue - the rule is still
   *  shown, so somebody can delete it rather than wonder why nothing happens. */
  productName: string | null
  sku: string | null
  supplierId: string | null
  supplierName: string | null
  reorderPoint: number
  reorderQty: number
  enabled: boolean
  lastSuggestedAt: string | null
  createdAt: string
  updatedAt: string
}

/** One product the levels say should be bought, with the arithmetic shown. */
export type PoReorderSuggestion = {
  ruleId: string
  productId: string
  productName: string
  sku: string | null
  supplierId: string | null
  supplierName: string | null
  reorderPoint: number
  reorderQty: number
  /** Null where nothing is keeping a count of this product. */
  inStock: number | null
  /** On purchase orders that have not fully arrived, drafts included. */
  onOrder: number
  available: number
  suggestedQty: number
  unitCost: string
  /** Where `unitCost` came from - see `unitCostFor` in lib/reordering.ts. */
  costSource: PoCostSource
  /** The price list that priced it, where one did. */
  catalogueName: string | null
  /** What the supplier calls this thing on their own list, where their list
   *  names the code. It is what goes on the purchase order line, because they
   *  are the ones reading it. */
  catalogueDescription: string | null
  taxRatePercent: string
  supplierSku: string | null
  /** Net of tax, at the suggested quantity. */
  lineValue: string
  lastSuggestedAt: string | null
  /** Why this one cannot become an order line. Null when nothing is in the way. */
  blockedReason: string | null
}

/** Everything one supplier should be sent, and whether the nightly run will. */
export type PoReorderPlan = {
  supplierId: string
  supplierName: string
  currency: string
  lines: PoReorderSuggestion[]
  /** Net of tax, before carriage. */
  goodsValue: string
  minimumOrderValue: string | null
  /** How far under the minimum this comes, or null when it clears it. */
  shortOfMinimum: string | null
  carriageAmount: string
  /** True when the goods value has earned free carriage. */
  carriagePaid: boolean
  /** Whether the nightly run would raise this one on its own. */
  auto: boolean
  /** Why it would not, in a sentence. Null when it would. */
  holdReason: string | null
}

/** What the planner made of the whole catalogue. */
export type PoReorderReview = {
  suggestions: PoReorderSuggestion[]
  plans: PoReorderPlan[]
  /** Rules with enough on the shelf to be left alone. */
  restingCount: number
}

/** What one run of the reorder job actually raised. */
export type PoReorderRunResult = {
  ordersCreated: {
    id: string
    number: string
    supplierId: string
    supplierName: string
    currency: string
    total: string
    lineCount: number
  }[]
  /** Suppliers the run deliberately left alone, and why. */
  held: { supplierId: string; supplierName: string; reason: string }[]
  suggested: number
  blocked: number
  /** Set when the run could do nothing at all - no catalogue, say. */
  skipped: string | null
}

// ---------------------------------------------------------------------------
// Reporting, chasing and export
// ---------------------------------------------------------------------------
//
// Every money figure below is in the site's BASE currency, converted once at the
// rate stored on the row it came from - the order's rate for anything still on
// order, the bill's own rate for anything invoiced. Mixing a euro order into a
// sterling total without saying so is the one thing a purchasing report must
// never do, so the screen says which currency it is in, out loud.

/** One supplier's share of what the site has committed to and not yet received. */
export type PoCommitmentSupplier = {
  supplierId: string
  supplierName: string
  value: string
  orderCount: number
  lineCount: number
}

/** One line of an accrual: goods here without an invoice, or the other way round. */
export type PoAccrualRow = {
  orderId: string
  orderNumber: string
  supplierId: string
  supplierName: string
  description: string
  qty: string
  value: string
}

/** An order past its date with something still owing. */
export type PoOverdueOrder = {
  orderId: string
  orderNumber: string
  status: PoStatus
  supplierId: string
  supplierName: string
  dueDate: string
  daysLate: number
  outstandingLines: number
  outstandingValue: string
  /** Off the audit log. Null when nobody has chased this one. */
  lastChasedAt: string | null
}

/** One month of the spend chart. Empty months are present, with zeroes. */
export type PoSpendPoint = {
  key: string
  label: string
  billed: string
  credited: string
  net: string
}

/** Spend with one supplier over the chosen window. */
export type PoSpendSupplier = {
  supplierId: string
  supplierName: string
  billed: string
  credited: string
  net: string
  billCount: number
}

/** Spend under one bookkeeping category. The name is resolved where the books
 *  are installed; otherwise only the id is known, and the screen says so. */
export type PoSpendCategory = {
  categoryId: string | null
  categoryName: string | null
  net: string
  lineCount: number
}

/** Everything the Reports tab draws, in one payload. */
export type PoReports = {
  baseCurrency: string
  /** The window the spend halves cover, as plain days. */
  from: string
  to: string
  today: string
  hasBooks: boolean
  committed: {
    total: string
    orderCount: number
    suppliers: PoCommitmentSupplier[]
  }
  overdue: PoOverdueOrder[]
  receivedNotInvoiced: { total: string; rows: PoAccrualRow[] }
  invoicedNotReceived: { total: string; rows: PoAccrualRow[] }
  spend: {
    billed: string
    credited: string
    net: string
    byMonth: PoSpendPoint[]
    bySupplier: PoSpendSupplier[]
    byCategory: PoSpendCategory[]
  }
  chase: {
    enabled: boolean
    afterDays: number
    repeatDays: number
    decisions: PoChaseDecision[]
  }
}

/** Whether one order is due a chase today, and the sentence saying why not. */
export type PoChaseDecision = {
  orderId: string
  orderNumber: string
  supplierId: string
  supplierName: string
  dueDate: string | null
  daysLate: number
  lastChasedAt: string | null
  due: boolean
  reason: string
}

/** What one chase run actually sent. */
export type PoChaseRunResult = {
  chased: { orderId: string; orderNumber: string; supplierName: string; to: string }[]
  failed: { orderId: string; orderNumber: string; message: string }[]
  /** Considered and left alone. */
  skipped: number
  /** Set when the run did nothing at all because the owner has it switched off. */
  heldBack: string | null
}

/** The four things purchasing will hand you as a spreadsheet. */
export const PO_EXPORT_KINDS = ['orders', 'lines', 'receipts', 'bills'] as const
export type PoExportKind = (typeof PO_EXPORT_KINDS)[number]

/** The tile on the admin dashboard. */
export type PoDashboardSummary = {
  baseCurrency: string
  openOrders: number
  committedValue: string
  overdueCount: number
  billsToLookAt: number
}

// ---------------------------------------------------------------------------
// Supplier catalogues
//
// The supplier's own price list, kept as data so an order can be drafted at what
// they are charging today rather than at whatever was typed into the product
// when it was created. Off by default - `supplierCatalogues` in the settings.
// ---------------------------------------------------------------------------

/** One price list belonging to one supplier, as the Catalogues tab lists it. */
/** What the numbers on a price list mean before anybody works out a cost. */
export const PO_PRICE_BASES = ['NET', 'RETAIL'] as const
export type PoPriceBasis = (typeof PO_PRICE_BASES)[number]

export type PoSupplierCatalogue = {
  id: string
  supplierId: string
  supplierName: string
  name: string
  nameKey: string
  /** Where the list came from. Provenance only - nothing fetches it. */
  sourceUrl: string | null
  /** The shop catalogue row this was picked from, and its name at the time.
   *  A soft link: shop may be uninstalled and the row may be renamed or
   *  deleted, and this record still has to read sensibly afterwards. */
  shopCatalogueId: string | null
  shopCatalogueName: string | null
  currency: string
  /** Whether the prices on it are already trade net, or are retail with the
   *  supplier's discount still to come off at import. */
  priceBasis: PoPriceBasis
  effectiveFrom: string | null
  lastImportedAt: string | null
  itemCount: number
  notes: string | null
  /** Which row of the spreadsheet the headings are on, where somebody has said
   *  so by hand. Null leaves it to be worked out, which is what happens on every
   *  list nobody has had to correct. */
  headerRow: number | null
  /** Which column feeds which field, where somebody has said so by hand. Held
   *  by position AND by heading, so a supplier inserting a column shifts the
   *  positions without changing what gets read. */
  columnMap: Record<string, { index: number; header: string }> | null
  createdAt: string
  updatedAt: string
}

/** One line of a supplier's price list. */
export type PoCatalogueItem = {
  id: string
  catalogueId: string
  supplierSku: string
  /** Trimmed, uppercased and stripped of punctuation - what matching uses. */
  supplierSkuKey: string
  description: string
  unitCost: string | null
  packSize: string | null
  minimumOrderQty: string | null
  leadTimeDays: number | null
  discountGroup: string | null
  /** What this line is, for a rule that prices by kind rather than by code -
   *  a sale surcharge, say (see `PoSupplierSurchargeRate`). Whatever the
   *  supplier's own sheet calls it. Unlike `discountGroup` this IS read at
   *  pricing time - see `PoCatalogueCost.category`. */
  category: string | null
  discontinued: boolean
}

/** What a supplier's current list says about one code, ready to price a line
 *  with. Keyed by `supplierSkuKey` wherever a lookup is handed about. */
export type PoCatalogueCost = {
  catalogueId: string
  catalogueName: string
  supplierSku: string
  description: string
  unitCost: string | null
  discontinued: boolean
  leadTimeDays: number | null
  minimumOrderQty: string | null
  category: string | null
}

/** Why a purchase order line is priced the way it is.
 *
 *  Worth carrying rather than inferring: "the same number as the product" and
 *  "the supplier's list happens to agree with the product" look identical on
 *  the screen and mean quite different things when the price is queried. */
export const PO_COST_SOURCES = ['CATALOGUE', 'PRODUCT', 'NONE'] as const
export type PoCostSource = (typeof PO_COST_SOURCES)[number]

/** One thing the supplier's list and the shop disagree about. */
export type PoCatalogueFinding = {
  kind: 'UNKNOWN_CODE' | 'DISCONTINUED' | 'PRICE_MOVED'
  productId: string
  productName: string
  /** The code the shop is selling this under - `supplier_sku`, or our own SKU
   *  where the product has never been given one of theirs. */
  code: string
  /** Blank where the finding is that the code is not in the list at all. */
  catalogueName: string
  /** The shop's `cost_price`, and the supplier's list price, where both exist. */
  ourCost: string | null
  theirCost: string | null
  /** The sentence shown on the screen. */
  message: string
}

/** What the whole reconciliation found, for one supplier. */
export type PoCatalogueReconciliation = {
  supplierId: string
  supplierName: string
  /** Products the shop files under this supplier, and how many of their codes
   *  the current lists actually name. */
  productCount: number
  matchedCount: number
  findings: PoCatalogueFinding[]
  /** Codes in the lists that nothing in the shop is sold under. Not a problem -
   *  a supplier sells far more than any one shop lists - so it is a count and
   *  not a finding each. */
  unsoldCodeCount: number
}

/** One way an incoming price list differs from the one it replaces.
 *
 *  RENAMED is the interesting one and the reason this comparison happens at
 *  all: a supplier who reissues the same chair under a new code leaves every
 *  product filed against the old one unbuyable, and nothing else would say so. */
export type PoCatalogueChange = {
  kind: 'ADDED' | 'REMOVED' | 'RENAMED' | 'REPRICED' | 'DISCONTINUED' | 'RESTORED'
  supplierSku: string
  description: string
  /** The code this one appears to have become, on a RENAMED. */
  becomes: string | null
  wasCost: string | null
  nowCost: string | null
  message: string
}

/** What an import is about to do, shown before it does it. */
export type PoCatalogueImportPreview = {
  catalogueId: string
  catalogueName: string
  /** Which spreadsheet column filled which field. */
  columns: Record<string, string | null>
  /** Where the text came from: a file somebody chose, or the address on file. */
  source: 'FILE' | 'LINK'
  /** The address actually read, where it was a link. Not always the one on the
   *  list: a Google Sheet page is rewritten to its CSV form before fetching. */
  sourceUrl: string | null
  priceBasis: PoPriceBasis
  /** The percentage taken off, where this was a retail list and the supplier
   *  has a discount recorded. Null says the prices are exactly as they arrived. */
  discountApplied: string | null
  itemCount: number
  blankRows: number
  duplicateRows: number
  /** The first few rows that could not be read. A file whose columns have been
   *  pointed at the wrong things produces one of these per row, and forty
   *  thousand of them is a response nobody can use and everybody has to wait
   *  for - so the count is complete and the list is a sample. */
  problems: { row: number; message: string }[]
  problemCount: number
  changes: PoCatalogueChange[]
  /** Everything the comparison found, summarised, because a range refresh can
   *  easily produce a thousand changes and nobody reads a thousand lines. */
  changeCounts: Record<PoCatalogueChange['kind'], number>
  /** Which spreadsheet column, by position, filled which field. -1 for none. */
  columnIndexes: Record<string, number>
  /** The row the headings were read off, as the spreadsheet numbers it. Zero
   *  where none could be found, which is the case that needs somebody to say. */
  headerRow: number
  /** The top of the file as it arrived, so the screen can show what is in each
   *  column and offer a different one. Cells are cut short. */
  topRows: string[][]
  /** What was read, in the form the list can remember it. */
  mapping: { headerRow: number; columns: Record<string, { index: number; header: string }> }
  /** Which version of the list this comparison was worked out from. Sent back
   *  when the import is applied, so a list fetched again cannot have changed
   *  underneath somebody between reading and agreeing. */
  fingerprint: string
}

// ---------------------------------------------------------------------------
// A supplier's credit note
// ---------------------------------------------------------------------------

/** One credit note filed on an order, as the order screen lists it. */
export type PoCreditNote = {
  id: string
  orderId: string | null
  supplierId: string
  /** Set where it is the credit a return was waiting for: the return carried
   *  the money to the books, and this is its paperwork. */
  returnId: string | null
  returnNumber: string | null
  supplierCreditNumber: string
  creditDate: string
  currency: string
  netAmount: string
  taxAmount: string
  total: string
  reason: string | null
  /** The books took it. Never true for one that settled a return: the return's
   *  own entry is the one in the books. */
  posted: boolean
  booksOutcome: unknown
  file: { url: string; originalName: string | null } | null
  createdAt: string
  /** What it gives money back for, line by line. */
  lines: PoCreditNoteLine[]
  /** Their total as read off the document, where it was. */
  statedTotal: string | null
}

/** One thing a credit note gives money back for: a line of the order, or
 *  something not on it (`orderLineId` null). */
export type PoCreditNoteLine = {
  id: string
  orderLineId: string | null
  description: string
  qty: string | null
  netAmount: string
  taxRatePercent: string
  taxAmount: string
}

/** A line of an order as the credit note form offers it: what it cost, and
 *  what has been invoiced, returned and credited against it already. */
export type PoCreditableLine = {
  id: string
  description: string
  supplierSku: string | null
  qty: string
  qtyCancelled: string
  qtyInvoiced: string
  qtyReturned: string
  /** Net, before VAT. */
  lineTotal: string
  taxRatePercent: string
  netCredited: string
  isCharge: boolean
}

/** A return on an order still waiting for its credit, offered when a credit
 *  note is filed so the one can settle the other. */
export type PoReturnAwaitingCredit = {
  id: string
  number: string
  creditExpected: string
  creditReceived: string
  currency: string
}
