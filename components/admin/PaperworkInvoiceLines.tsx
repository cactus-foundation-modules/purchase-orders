'use client'

import { useEffect, useMemo, useState } from 'react'
import { billTotals, firstInvoiceCharges, highestTaxRate } from '@/modules/purchase-orders/lib/billing'
import { extraChargeProblem, splitGross, type ExtraCharge } from '@/modules/purchase-orders/lib/credit-note-figures'
import { matchPartInvoice, statedBelow, type ChosenLines } from '@/modules/purchase-orders/lib/part-invoice'
import type { PoBillableLine, PoBillableOrder } from '@/modules/purchase-orders/lib/types'
import { input, Money, muted, table, td, tdRight, th, thRight } from './ui'

// Which lines of the order a supplier's invoice covers, for an invoice filed by
// hand from the Paperwork list.
//
// A supplier who ships what they have and invoices it sends an invoice that
// comes to less than the order, and the rest follows on a second one. Filing
// the first as "everything left" bills lines that have not been invoiced yet -
// and, once that bill is approved, closes an order that still has an invoice to
// come. So the person filing it says which lines it covers. Where their total
// gives the lines away (lib/part-invoice.ts) they are ticked to start with;
// where it is short and nothing fits, nothing is, and they tick them.
//
// And a supplier who has invoiced the whole order sometimes sends a second
// invoice for something extra - a delivery charge, a surcharge they forgot.
// A charge already put on the order (from the order screen) is just another
// line here to tick. One that is not on it yet is typed in below: filing puts
// it on the order as a charge (lib/order-charges.ts) and the bill covers it. On
// an order with nothing left to invoice that is the only thing it can be.

type Row = {
  orderLineId: string
  description: string
  supplierSku: string | null
  isCharge: boolean
  stillOwed: number
  unitCost: string
  taxRatePercent: string
}

function stillOwed(line: PoBillableLine): number {
  return Math.max(0, Number(line.qtyOrdered) - Number(line.qtyCancelled) - Number(line.qtyInvoiced))
}

function full(qty: number): string {
  return String(Number(qty.toFixed(3)))
}

export function PaperworkInvoiceLines({
  orderId,
  statedTotal,
  disabled,
  onChange,
}: {
  orderId: string
  /** Their total as read off the invoice, if it was. */
  statedTotal: string | null
  disabled: boolean
  /** The lines ticked, or null while the order is loading or could not be. */
  onChange: (chosen: ChosenLines | null) => void
}) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [currency, setCurrency] = useState('GBP')
  const [charges, setCharges] = useState({ carriageAmount: '0', surchargeAmount: '0' })
  const [qtys, setQtys] = useState<Record<string, string>>({})
  const [withCharges, setWithCharges] = useState(true)
  const [extraOn, setExtraOn] = useState(false)
  const [extra, setExtra] = useState<ExtraCharge>({ description: '', net: '', taxRatePercent: '0' })
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    // A different order is a fresh copy of this (the row keys it by order), so
    // there is nothing to reset here first.
    let live = true
    fetch(`/api/m/purchase-orders/admin/orders/${orderId}/billable`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { order?: PoBillableOrder } | null) => {
        if (!live) return
        if (!data?.order) {
          setError('What is still to be invoiced on that order could not be loaded.')
          setRows([])
          return
        }
        const order = data.order
        const loaded = order.lines
          .map((line) => ({
            orderLineId: line.orderLineId,
            description: line.description,
            supplierSku: line.supplierSku,
            isCharge: line.isCharge,
            stillOwed: stillOwed(line),
            unitCost: line.unitCost,
            taxRatePercent: line.taxRatePercent,
          }))
          .filter((line) => line.stillOwed > 0)
        const orderCharges = firstInvoiceCharges(
          { carriageAmount: order.carriageAmount, surchargeAmount: order.surchargeAmount },
          order.lines,
        )

        // Where to start: everything left, unless their total says otherwise.
        const everything = Object.fromEntries(loaded.map((line) => [line.orderLineId, full(line.stillOwed)]))
        let start = everything
        let startCharges = true
        if (statedTotal) {
          const match = matchPartInvoice(
            loaded.map((line) => ({
              orderLineId: line.orderLineId,
              left: line.stillOwed,
              unitCost: line.unitCost,
              taxRatePercent: line.taxRatePercent,
            })),
            statedTotal,
            orderCharges,
          )
          const allTotal = billTotals({
            lines: loaded.map((line) => ({ qty: line.stillOwed, unitCost: line.unitCost, taxRatePercent: line.taxRatePercent })),
            carriageAmount: orderCharges.carriageAmount,
            carriageTaxRatePercent: highestTaxRate(loaded),
            surchargeAmount: orderCharges.surchargeAmount,
          }).total
          if (match.kind === 'match' && statedBelow(statedTotal, allTotal)) {
            const ticked = new Map(match.ticks.map((tick) => [tick.lineId, tick.qty]))
            start = Object.fromEntries(loaded.map((line) => [line.orderLineId, ticked.get(line.orderLineId) ?? '0']))
            startCharges = match.withCharges
          } else if (statedBelow(statedTotal, allTotal)) {
            start = Object.fromEntries(loaded.map((line) => [line.orderLineId, '0']))
          }
        }

        // The order's own rate for anything extra, and - where nothing is left
        // on its lines - their whole total as the extra charge, before VAT.
        const rate = highestTaxRate(order.lines)
        const nothingLeft = loaded.length === 0
        setExtraOn(nothingLeft)
        setExtra({
          description: '',
          net: nothingLeft && statedTotal ? (splitGross(statedTotal, rate)?.net ?? '') : '',
          taxRatePercent: rate,
        })

        setCurrency(order.currency)
        setCharges(orderCharges)
        setRows(loaded)
        setQtys(start)
        setWithCharges(startCharges)
      })
      .catch(() => {
        if (!live) return
        setError('What is still to be invoiced on that order could not be loaded.')
        setRows([])
      })
    return () => {
      live = false
    }
  }, [orderId, statedTotal])

  const hasCharges = Number(charges.carriageAmount) !== 0 || Number(charges.surchargeAmount) !== 0

  // Only a complete extra charge is sent: half-typed, it would be refused, and
  // the button stays off until it is finished.
  const extraReady = extraOn && extraChargeProblem(extra) === null

  const chosen = useMemo<ChosenLines | null>(() => {
    if (!rows) return null
    const ticks = rows
      .map((row) => ({ lineId: row.orderLineId, qty: (qtys[row.orderLineId] ?? '0').trim() || '0' }))
      .filter((tick) => Number(tick.qty) > 0)
    return { ticks, withCharges: hasCharges && withCharges, extra: extraReady ? extra : null }
  }, [rows, qtys, withCharges, hasCharges, extraReady, extra])

  useEffect(() => {
    onChange(chosen)
  }, [chosen, onChange])

  const ours = useMemo(() => {
    if (!rows) return null
    const picked = rows
      .map((row) => ({ qty: Number(qtys[row.orderLineId] ?? 0) || 0, unitCost: row.unitCost, taxRatePercent: row.taxRatePercent }))
      .filter((line) => line.qty > 0)
    if (extraReady) picked.push({ qty: 1, unitCost: extra.net, taxRatePercent: extra.taxRatePercent })
    const on = hasCharges && withCharges
    return billTotals({
      lines: picked,
      carriageAmount: on ? charges.carriageAmount : '0',
      carriageTaxRatePercent: highestTaxRate(picked),
      surchargeAmount: on ? charges.surchargeAmount : '0',
    }).total
  }, [rows, qtys, withCharges, hasCharges, charges, extraReady, extra])

  if (error) return <div style={{ ...muted, color: 'var(--color-danger)' }}>{error}</div>
  if (!rows) return <div style={muted}>Loading what is still to be invoiced…</div>

  const differs = statedTotal !== null && ours !== null && Math.abs(Math.abs(Number(statedTotal)) - Number(ours)) >= 0.025
  const nothingLeft = rows.length === 0

  const extraFields = (
    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', marginTop: '0.375rem' }}>
      <input
        style={{ ...input, width: 'auto', minWidth: 220 }}
        value={extra.description}
        onChange={(e) => setExtra((current) => ({ ...current, description: e.target.value }))}
        placeholder="What it is for, e.g. Delivery"
        aria-label="What the extra charge is for"
        maxLength={200}
        disabled={disabled}
      />
      <input
        style={{ ...input, width: '7rem', textAlign: 'right' }}
        inputMode="decimal"
        value={extra.net}
        onChange={(e) => setExtra((current) => ({ ...current, net: e.target.value }))}
        placeholder="0.00"
        aria-label="The extra charge before VAT"
        disabled={disabled}
      />
      <span style={muted}>before VAT, at</span>
      <input
        style={{ ...input, width: '4.5rem', textAlign: 'right' }}
        inputMode="decimal"
        value={extra.taxRatePercent}
        onChange={(e) => setExtra((current) => ({ ...current, taxRatePercent: e.target.value }))}
        aria-label="The VAT rate on the extra charge, in per cent"
        disabled={disabled}
      />
      <span style={muted}>% VAT</span>
    </div>
  )

  return (
    <div style={{ width: '100%', marginTop: '0.25rem' }}>
      {nothingLeft ? (
        <div style={muted}>
          Everything on that order&rsquo;s lines has been invoiced already, so a second invoice is for something extra.
          Say what: it goes on the order as a charge, and on a draft bill for somebody to read before the order is closed.
        </div>
      ) : (
        <div style={muted}>
          Which lines does their invoice cover? Anything left unticked stays to be invoiced, for their next invoice.
        </div>
      )}
      {!nothingLeft && (
      <div style={{ overflowX: 'auto' }}>
        <table style={table}>
          <thead>
            <tr>
              <th style={th}>On it</th>
              <th style={th}>Line</th>
              <th style={thRight}>Still to invoice</th>
              <th style={thRight}>Invoiced now</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const qty = qtys[row.orderLineId] ?? '0'
              const on = Number(qty) > 0
              return (
                <tr key={row.orderLineId}>
                  <td style={td}>
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={disabled}
                      aria-label={`Their invoice covers ${row.description}`}
                      onChange={(e) =>
                        setQtys((current) => ({ ...current, [row.orderLineId]: e.target.checked ? full(row.stillOwed) : '0' }))
                      }
                    />
                  </td>
                  <td style={td}>
                    {row.description}
                    {row.isCharge ? <span style={muted}> (charge)</span> : null}
                    {row.supplierSku ? <span style={muted}> ({row.supplierSku})</span> : null}
                  </td>
                  <td style={tdRight}>{full(row.stillOwed)}</td>
                  <td style={tdRight}>
                    <input
                      style={{ ...input, width: '5.5rem', textAlign: 'right' }}
                      inputMode="decimal"
                      value={qty}
                      disabled={disabled}
                      aria-label={`How many of ${row.description} their invoice covers`}
                      onChange={(e) => setQtys((current) => ({ ...current, [row.orderLineId]: e.target.value }))}
                    />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      )}
      {!nothingLeft && (
        <label style={{ display: 'flex', gap: '0.375rem', alignItems: 'center', marginTop: '0.375rem' }}>
          <input type="checkbox" checked={extraOn} disabled={disabled} onChange={(e) => setExtraOn(e.target.checked)} />
          It also has a charge on it that is not on the order yet
        </label>
      )}
      {extraOn && extraFields}
      {hasCharges && (
        <label style={{ display: 'flex', gap: '0.375rem', alignItems: 'center', marginTop: '0.375rem' }}>
          <input type="checkbox" checked={withCharges} disabled={disabled} onChange={(e) => setWithCharges(e.target.checked)} />
          The order&rsquo;s carriage and surcharge are on this one
        </label>
      )}
      <div style={{ marginTop: '0.375rem', fontWeight: differs ? 600 : undefined }}>
        Ours for those: <Money value={ours} currency={currency} />
        {statedTotal !== null && (
          <>
            {' · '}their invoice: <Money value={String(Math.abs(Number(statedTotal)))} currency={currency} />
            {differs ? ' - they do not agree yet, and the bill will say so.' : ''}
          </>
        )}
      </div>
    </div>
  )
}
