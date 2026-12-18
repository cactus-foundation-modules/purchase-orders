-- Purchase Orders - charges added to an order after it went out, and a
-- supplier's credit note, line by line.
--
-- CHARGES. A supplier who invoices the whole order and then sends a second
-- invoice for something nobody ordered - a delivery charge, a surcharge they
-- forgot - used to leave that money nowhere on the order. Now it goes on as a
-- line, marked `is_charge`: a line with nothing to deliver, which every count of
-- what has arrived treats as already here (lib/progress.ts), so it never holds
-- up booking in, chasing or closing. It is invoiced like any other line, which
-- is how the second invoice gets something to cover.
--
-- CREDIT NOTES. Until now the only credit this module knew was the one a
-- return waits for. A credit note for anything else - an overcharge, a price
-- put right, a delivery charge waived - had nowhere to go but somebody's inbox.
-- One row per credit note, filed on the order it is against, and one row per
-- line of the order it credits (or per thing it credits that is not on the
-- order, with no order line). Where it is the credit a return was waiting for,
-- `return_id` says so and the return carries the money to the books, exactly as
-- before: this row is then the paperwork, not a second credit. Otherwise this
-- row IS the credit, and goes to the books itself.
--
-- `books_number` is the number the books know it by, kept rather than worked
-- out again, so sending it a second time after its order is deleted cannot
-- make the books think it is a different credit.
--
-- Additive and idempotent. 001 carries the same for a fresh install.
ALTER TABLE "po_order_lines" ADD COLUMN IF NOT EXISTS "is_charge" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "po_credit_notes" (
    "id"                      TEXT        NOT NULL DEFAULT gen_random_uuid()::text,
    "order_id"                TEXT,
    "supplier_id"             TEXT        NOT NULL,
    "return_id"               TEXT,
    "supplier_credit_number"  TEXT        NOT NULL,
    "books_number"            TEXT        NOT NULL,
    "credit_date"             DATE        NOT NULL,
    "currency"                TEXT        NOT NULL DEFAULT 'GBP',
    "fx_rate"                 NUMERIC(18,8) NOT NULL DEFAULT 1,
    "net_amount"              NUMERIC(12,2) NOT NULL DEFAULT 0,
    "tax_amount"              NUMERIC(12,2) NOT NULL DEFAULT 0,
    "total"                   NUMERIC(12,2) NOT NULL DEFAULT 0,
    "stated_total"            NUMERIC(12,2),
    "reason"                  TEXT,
    "source"                  TEXT        NOT NULL DEFAULT 'ADMIN',
    "posted"                  BOOLEAN     NOT NULL DEFAULT false,
    "posted_at"               TIMESTAMPTZ,
    "books_outcome"           JSONB       NOT NULL DEFAULT '{}',
    "attachment_media_id"     TEXT,
    "attachment_note"         TEXT,
    "created_by_user_id"      TEXT,
    "created_at"              TIMESTAMPTZ NOT NULL DEFAULT now(),
    "updated_at"              TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT "po_credit_notes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "po_credit_notes_source_check" CHECK ("source" IN ('ADMIN','INBOX')),
    CONSTRAINT "po_credit_notes_total_check" CHECK ("total" > 0),
    CONSTRAINT "po_credit_notes_order_fk" FOREIGN KEY ("order_id") REFERENCES "po_orders" ("id") ON DELETE SET NULL,
    CONSTRAINT "po_credit_notes_supplier_fk" FOREIGN KEY ("supplier_id") REFERENCES "po_suppliers" ("id") ON DELETE RESTRICT,
    CONSTRAINT "po_credit_notes_return_fk" FOREIGN KEY ("return_id") REFERENCES "po_returns" ("id") ON DELETE SET NULL
);
-- One supplier cannot credit the same note twice, however they capitalise it.
CREATE UNIQUE INDEX IF NOT EXISTS "po_credit_notes_supplier_number_unique"
    ON "po_credit_notes" ("supplier_id", lower("supplier_credit_number"));
CREATE INDEX IF NOT EXISTS "po_credit_notes_order_idx" ON "po_credit_notes" ("order_id");

-- What a credit note credits. `order_line_id` is the line of the order it is
-- against, null for something that is not on the order. `qty` is how many of
-- that line, where the credit is for a number of them, and null where it is
-- for money alone (a price put right). `net_amount` is the money, before VAT,
-- at the line's own rate.
CREATE TABLE IF NOT EXISTS "po_credit_note_lines" (
    "id"                TEXT          NOT NULL DEFAULT gen_random_uuid()::text,
    "credit_note_id"    TEXT          NOT NULL,
    "order_line_id"     TEXT,
    "position"          INTEGER       NOT NULL DEFAULT 0,
    "description"       TEXT          NOT NULL,
    "qty"               NUMERIC(12,3),
    "net_amount"        NUMERIC(12,2) NOT NULL,
    "tax_rate_percent"  NUMERIC(5,2)  NOT NULL DEFAULT 0,
    "tax_amount"        NUMERIC(12,2) NOT NULL DEFAULT 0,
    "created_at"        TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT "po_credit_note_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "po_credit_note_lines_net_check" CHECK ("net_amount" > 0),
    CONSTRAINT "po_credit_note_lines_note_fk" FOREIGN KEY ("credit_note_id") REFERENCES "po_credit_notes" ("id") ON DELETE CASCADE,
    CONSTRAINT "po_credit_note_lines_order_line_fk" FOREIGN KEY ("order_line_id") REFERENCES "po_order_lines" ("id") ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS "po_credit_note_lines_note_idx" ON "po_credit_note_lines" ("credit_note_id");
CREATE INDEX IF NOT EXISTS "po_credit_note_lines_order_line_idx" ON "po_credit_note_lines" ("order_line_id");
