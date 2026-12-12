-- Two things a supplier with a simpler offer than a clearance code needs.
--
-- 1. How far each surcharge rate reaches.
--
--    015 charged a rate only on sale-coded lines (a clearance code on the order
--    item) and only while the order sat under the supplier's threshold. That is
--    one supplier's terms. Others charge per unit on everything they deliver,
--    and some charge on certain kinds of goods whatever the order is worth
--    ("chairs always £7 each, furniture £40 each under £300"). So each rate now
--    says, for itself:
--
--      all_lines - charged on every line of that category, not only the ones
--                  bought under a sale code;
--      always    - charged whatever the order is worth: the threshold neither
--                  waives it nor caps it.
--
--    Both default false, which is exactly the behaviour every existing rate had.
ALTER TABLE "po_supplier_surcharge_rates" ADD COLUMN IF NOT EXISTS "all_lines" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "po_supplier_surcharge_rates" ADD COLUMN IF NOT EXISTS "always" BOOLEAN NOT NULL DEFAULT false;

-- 2. Codes that differ only in punctuation are different products.
--
--    004 made a list's codes unique on the punctuation-blind key, so a supplier
--    numbering a rectangular table DRL1200-C-KO and a circular one DRL1200C-K-O
--    could only ever have one of them in a list - and every lookup for the other
--    priced it as the first. Uniqueness now sits on the code as written (trimmed,
--    uppercased); the key keeps its own index for the fallback lookup.
DROP INDEX IF EXISTS "po_catalogue_items_code_unique";
CREATE UNIQUE INDEX IF NOT EXISTS "po_catalogue_items_exact_code_unique"
    ON "po_catalogue_items" ("catalogue_id", upper(btrim("supplier_sku")));
