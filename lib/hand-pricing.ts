import { prisma } from '@/lib/db/prisma'
import { catalogueCostsForSupplier, findListedCost, hasSaleSkuColumn } from './catalogues'
import { netTotalFor, readSuppliersForOrder, spendTowardThreshold, surchargeFor } from './from-order'

// Pricing for an order typed in by hand, rather than raised off a customer
// order. The from-order planner already prices every line off the supplier's
// own list and works out their surcharge; an order built in the editor got
// neither, so a line typed under the supplier's code went out at whatever was
// typed and the surcharge box sat at nought however the supplier charges. This
// is the same lookup and the same surcharge rule, asked about the lines on the
// form.

export type HandLineIn = {
  code: string
  qty: string
  unitCost: string
}

export type HandLinePrice = {
  code: string
  /** The price on the supplier's list. Null where no list of theirs names the code. */
  unitCost: string | null
  description: string | null
  category: string | null
  catalogueName: string | null
  discontinued: boolean
}

export type HandPricing = {
  lines: HandLinePrice[]
  /** The supplier's surcharge on these lines, to the penny. '0.00' for a
   *  supplier with no rates. */
  surcharge: string
}

/** Lines with a usable quantity, as numbers - what the surcharge rule counts. */
function qtyOf(value: string): number {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/**
 * The surcharge for one hand-built order. Pure, so the rule can be tested
 * without a database: `listed` is what the supplier's list said about each
 * line (by position), `saleCodes` the codes the shop sells on offer under.
 */
export function handSurcharge(
  lines: HandLineIn[],
  listed: Array<{ category: string | null } | null>,
  saleCodes: Set<string>,
  carriageAmount: string,
  threshold: string | null,
  rates: Parameters<typeof surchargeFor>[3],
): string {
  const counted = lines.map((line, i) => ({
    qty: qtyOf(line.qty),
    unitCost: line.unitCost.trim() === '' || !Number.isFinite(Number(line.unitCost)) ? '0' : line.unitCost,
    // A line counts as bought on sale when it goes out under a code the shop
    // sells on offer under - the same signal the from-order planner reads off
    // the customer's order line.
    onSale: saleCodes.has(line.code.trim().toUpperCase()),
    category: listed[i]?.category ?? null,
  }))
  const carriage = carriageAmount.trim() === '' || !Number.isFinite(Number(carriageAmount)) ? '0' : carriageAmount
  return surchargeFor(counted, spendTowardThreshold(netTotalFor(counted), carriage), threshold, rates)
}

async function saleCodesAmong(codes: string[]): Promise<Set<string>> {
  const wanted = [...new Set(codes.map((c) => c.trim().toUpperCase()).filter((c) => c !== ''))]
  if (wanted.length === 0 || !(await hasSaleSkuColumn())) return new Set()
  const rows = await prisma.$queryRaw<{ code: string }[]>`
    SELECT DISTINCT upper(btrim("sale_sku")) AS "code"
      FROM "shp_products"
     WHERE upper(btrim("sale_sku")) = ANY(${wanted}::text[])
  `
  return new Set(rows.map((r) => r.code))
}

export async function priceHandLines(supplierId: string, lines: HandLineIn[], carriageAmount: string): Promise<HandPricing> {
  const costs = await catalogueCostsForSupplier(supplierId)
  const priced: HandLinePrice[] = lines.map((line) => {
    const code = line.code.trim()
    const cost = code === '' ? undefined : findListedCost(costs, code)
    return {
      code,
      unitCost: cost?.unitCost ?? null,
      description: cost?.description?.trim() || null,
      category: cost?.category ?? null,
      catalogueName: cost ? cost.catalogueName : null,
      discontinued: cost?.discontinued ?? false,
    }
  })

  const supplier = (await readSuppliersForOrder()).find((s) => s.id === supplierId)
  if (!supplier || supplier.surchargeRates.length === 0) return { lines: priced, surcharge: '0.00' }

  const saleCodes = await saleCodesAmong(lines.map((l) => l.code))
  const threshold = supplier.surchargeThreshold == null ? null : String(supplier.surchargeThreshold)
  return {
    lines: priced,
    surcharge: handSurcharge(lines, priced, saleCodes, carriageAmount, threshold, supplier.surchargeRates),
  }
}
