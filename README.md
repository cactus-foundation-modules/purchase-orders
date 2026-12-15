<p align="center">
  <img src="module-art.webp" alt="Purchase Orders" width="640" />
</p>

# Purchase Orders

Buying, for [Cactus](https://github.com/usersaynoso/cactus-foundation) sites.

Keep a supplier list, raise a purchase order against it, send it out, and then
check what actually turned up against what you ordered before anybody pays for
it. Every change to an order is recorded, and once an order has gone to the
supplier the version they were sent is kept exactly as it was sent.

Stands on its own. It works with the Shop module (pick lines straight off your
catalogue, and optionally take goods into stock when they arrive) and with the
UK Bookkeeping module (approved bills go through to the books), but it needs
neither - a builder with no online shop and no books on the site still buys
things.

## What is in this release

- Suppliers, with the terms you buy on: a credit account or proforma, payment
  terms, lead times, minimum order value, carriage-paid thresholds.
- Purchase orders: draft, line editor, approval where you want one, and the
  full order lifecycle through to closed or cancelled.
- The order as a document you design yourself, printed as a PDF and emailed to
  the supplier, with every revision kept exactly as it was sent.
- Receiving: tick off what turned up, flag what came in over, and optionally
  move a stock count.
- Returns and debit notes, with the credit tracked until it arrives.
- Supplier bills, with a three-way match against what was ordered and what was
  delivered, their own invoice attached, and a query-or-approve flow.
- Approved bills and supplier credits going through to the books by themselves,
  where UK Bookkeeping is installed.
- Reorder levels per product, and the draft orders that follow when a count
  drops below one - grouped by supplier and mindful of their minimum.
- Proforma terms: an order to a supplier who invoices first waits for their
  proforma, waits again while somebody here marks it paid, and only then can
  they confirm it. Frozen onto the order, and overridable per order.
- Their paperwork, filed from either end: the proforma and the order
  acknowledgement can arrive through the supplier's own link or be uploaded here
  for the suppliers who email or post them. Their own reference number - the
  proforma invoice number, the sales order number - is read off the file where
  the box is left empty, and is always yours to correct.
- Proof of payment: file the screenshot or the remittance against the order and
  send it to the supplier as an attachment on the payment email, which marks the
  proforma paid at the same time. The date it was paid is recorded beside it
  (today unless you say otherwise), and a bill against the order is dated to
  that day when it is approved, because a payment made before the invoice is
  the tax point. The proof goes into the books with the bill.
- Standing delivery instructions per supplier, which go in every purchase order
  email to them - the first one and any revised one - for the request that
  belongs to that supplier and nobody else.
- An accounts department address per supplier, and a switch that sends the
  payment note there instead of to the people who take the orders - which is
  where a proforma tells you to send it.
- The status of an order on proforma terms says where it has actually got to:
  waiting for their proforma, proforma received, proforma paid.
- A link for the supplier: their own view of their own order, where they can
  download it as a PDF, send their proforma, confirm it with their own
  acknowledgement attached, offer a date line by line, report a shortage, and
  say what has actually left them - and change nothing at all. Scoped to one
  order, expiring, revocable, and stored only as a hash.
- Despatches and packing slips: what the supplier says they have sent, drop by
  drop, with a tracking number each - filed through their own link, or typed in
  here for the suppliers who would rather email - and a packing slip for every
  one, printed from a layout you design, carrying no prices and never naming the
  supplier, because on a drop-shipped order it is the customer who opens the box.
- Reports: what you have committed to and not yet received, what is late, goods
  in without an invoice, invoices in without the goods, and what you spend with
  whom, month by month and by category.
- Chasing: a note to a supplier whose order is late, on the schedule you set -
  or one you send yourself from the Reports tab.
- Four spreadsheets to take away: orders, order lines, deliveries and supplier
  invoices.
- A tile on the admin dashboard: what is out with suppliers, what it is worth,
  what is late, and how many invoices are waiting to be checked.

## Installation

Install the module from the Cactus admin panel under Modules.

## Configuration

Settings live under Settings, Purchase Orders. Grant `purchase-orders.access`
to whichever role(s) should see the section, `purchase-orders.create` to raise
and edit orders, `purchase-orders.approve` to approve them,
`purchase-orders.receive` to book deliveries in and send goods back,
`purchase-orders.bills` to enter and approve supplier invoices, and
`purchase-orders.settings` to change the settings.

## Extension points this module publishes

| Point | What it is |
|-------|------------|
| `shop.order-detail-panels` (contributed, not published) | This module's own Purchasing panel on a shop order. |
| `purchase-orders.settings-emails` | A settings slot for another module's panel, at the foot of Settings, Purchase Orders (`host` on its manifest `settingsTabs` entry). For anything with something to say about the emails this module sends - Unified Inbox uses it to ask which of the site's inboxes purchase orders go out as. Merged shape; the panel writes its own heading. |

## License

MIT
