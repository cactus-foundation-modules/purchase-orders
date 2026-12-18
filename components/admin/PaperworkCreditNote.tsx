'use client'

import { useEffect, useMemo, useState } from 'react'
import { highestTaxRate } from '@/modules/purchase-orders/lib/billing'
import {
  creditLineProblem,
  creditTotals,
  lineNetFor,
  type CreditLinePick,
} from '@/modules/purchase-orders/lib/credit-note-figures'
import { formatMoney } from '@/modules/purchase-orders/lib/money'
import type { PoCreditableLine, PoReturnAwaitingCredit } from '@/modules/purchase-orders/lib/types'
import { input, Money, muted, table, td, tdRight, th, thRight } from './ui'

// What a supplier's credit note gives money back for, for one filed by hand
// from the Paperwork list: the lines of the order it credits - how many of
// each, and how much - and anything on it that is not on the order at all.
// The same shape as ticking the lines an invoice covers, so a credit note
// lands against the goods or the charge it is about, and the order shows it.
//
// Where the order has a return waiting for its credit, that is offered too:
// the credit note then settles the return, and the return sends the credit to
// the books as it always has. Anything else - an overcharge, a price put right
// - is a credit on its own, and goes to the books itself.

export type CreditFields = { lines: CreditLinePick[]; returnId: string | null; reason: string | null }

type Entry = { on: boolean; qty: string; net: string }

function number(value: number): string {
  return String(Number(value.toFixed(3)))
}

/** Where a ticked line starts: what came back on a return, or one of it, at
 *  what the order paid; a charge, all of what is left of it. */
function startFor(line: PoCreditableLine): Entry {
  const left = Math.max(0, Number(line.lineTotal) - Number(line.netCredited))
  if (line.isCharge) return { on: true, qty: '', net: left.toFixed(2) }
  const live = Math.max(0, Number(line.qty) - Number(line.qtyCancelled))
  const returned = Number(line.qtyReturned)
  const qty = returned > 0 ? Math.min(returned, live) : Math.min(1, live)
  return { on: true, qty: number(qty), net: lineNetFor(qty, line) }
}

export function PaperworkCreditNote({
  orderId,
  statedTotal,
  disabled,
  onChange,
}: {
  orderId: string
  /** Their total as read off the document, if it was. */
  statedTotal: string | null
  disabled: boolean
  /** What it credits, or null until something is ticked and filled in. */
  onChange: (fields: CreditFields | null) => void
}) {
  const [returns, setReturns] = useState<PoReturnAwaitingCredit[] | null>(null)
  const [lines, setLines] = useState<PoCreditableLine[]>([])
  const [currency, setCurrency] = useState('GBP')
  const [entries, setEntries] = useState<Record<string, Entry>>({})
  const [extraOn, setExtraOn] = useState(false)
  const [extra, setExtra] = useState({ description: '', net: '', taxRatePercent: '0' })
  const [returnId, setReturnId] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    // A different order is a fresh copy of this (the row keys it by order).
    let live = true
    fetch(`/api/m/purchase-orders/admin/orders/${orderId}/credit-notes`)
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (data: { returnsAwaitingCredit?: PoReturnAwaitingCredit[]; lines?: PoCreditableLine[]; currency?: string } | null) => {
          if (!live) return
          if (!data?.lines) {
            setError('That order could not be loaded.')
            return
          }
          const waiting = data.returnsAwaitingCredit ?? []
          setReturns(waiting)
          setLines(data.lines)
          setCurrency(data.currency ?? 'GBP')
          setExtra((current) => ({ ...current, taxRatePercent: highestTaxRate(data.lines ?? []) }))
          // One return waiting, and their total is what it expects: that is
          // almost certainly the credit for it. Anything less sure starts on
          // nothing, so somebody chooses.
          const only = waiting.length === 1 ? waiting[0]! : null
          if (only && statedTotal && Math.abs(Math.abs(Number(statedTotal)) - Number(only.creditExpected)) < 0.005) {
            setReturnId(only.id)
          }
        },
      )
      .catch(() => {
        if (live) setError('That order could not be loaded.')
      })
    return () => {
      live = false
    }
  }, [orderId, statedTotal])

  const picks = useMemo<CreditLinePick[]>(() => {
    const out: CreditLinePick[] = []
    for (const line of lines) {
      const entry = entries[line.id]
      if (!entry?.on) continue
      out.push({
        orderLineId: line.id,
        description: line.description,
        qty: entry.qty.trim() === '' ? null : entry.qty.trim(),
        net: entry.net.trim(),
        taxRatePercent: line.taxRatePercent,
      })
    }
    if (extraOn) {
      out.push({ orderLineId: null, description: extra.description, qty: null, net: extra.net.trim(), taxRatePercent: extra.taxRatePercent.trim() })
    }
    return out
  }, [lines, entries, extraOn, extra])

  // Only complete lines are sent: half-typed, they would be refused, and the
  // button stays off until they are finished.
  const ready = picks.length > 0 && picks.every((pick) => creditLineProblem(pick) === null)
  const totals = useMemo(() => (ready ? creditTotals(picks) : null), [ready, picks])

  useEffect(() => {
    onChange(
      ready && returns !== null
        ? { lines: picks, returnId: returnId || null, reason: reason.trim() || null }
        : null,
    )
  }, [ready, picks, returnId, reason, returns, onChange])

  if (error) return <div style={{ ...muted, color: 'var(--color-danger)' }}>{error}</div>
  if (returns === null) return <div style={muted}>Loading the order…</div>

  const setEntry = (line: PoCreditableLine, patch: Partial<Entry>) =>
    setEntries((current) => {
      const was = current[line.id] ?? { on: false, qty: '', net: '' }
      return { ...current, [line.id]: { ...was, ...patch } }
    })

  const differs = statedTotal !== null && totals !== null && Math.abs(Math.abs(Number(statedTotal)) - Number(totals.total)) >= 0.025

  return (
    <div style={{ width: '100%', marginTop: '0.25rem' }}>
      <div style={muted}>
        What does their credit note give money back for? Tick the lines, then say how many and how much before VAT.
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={table}>
          <thead>
            <tr>
              <th style={th}>On it</th>
              <th style={th}>Line</th>
              <th style={thRight}>Paid</th>
              <th style={thRight}>Credited already</th>
              <th style={thRight}>How many</th>
              <th style={thRight}>Back, before VAT</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => {
              const entry = entries[line.id]
              const on = entry?.on === true
              return (
                <tr key={line.id}>
                  <td style={td}>
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={disabled}
                      aria-label={`Their credit note gives money back for ${line.description}`}
                      onChange={(e) =>
                        setEntries((current) => ({
                          ...current,
                          [line.id]: e.target.checked ? startFor(line) : { on: false, qty: '', net: '' },
                        }))
                      }
                    />
                  </td>
                  <td style={td}>
                    {line.description}
                    {line.isCharge ? <span style={muted}> (charge)</span> : null}
                    {line.supplierSku ? <span style={muted}> ({line.supplierSku})</span> : null}
                    {Number(line.qtyReturned) > 0 ? <span style={muted}> · {number(Number(line.qtyReturned))} sent back</span> : null}
                  </td>
                  <td style={tdRight}>
                    <Money value={line.lineTotal} currency={currency} />
                  </td>
                  <td style={tdRight}>
                    {Number(line.netCredited) > 0 ? <Money value={line.netCredited} currency={currency} /> : '-'}
                  </td>
                  <td style={tdRight}>
                    {!line.isCharge && (
                      <input
                        style={{ ...input, width: '5rem', textAlign: 'right' }}
                        inputMode="decimal"
                        value={entry?.qty ?? ''}
                        disabled={disabled || !on}
                        aria-label={`How many of ${line.description} it credits`}
                        onChange={(e) => {
                          const qty = e.target.value
                          const usable = qty.trim() !== '' && Number.isFinite(Number(qty)) && Number(qty) > 0
                          setEntry(line, usable ? { qty, net: lineNetFor(qty, line) } : { qty })
                        }}
                      />
                    )}
                  </td>
                  <td style={tdRight}>
                    <input
                      style={{ ...input, width: '6.5rem', textAlign: 'right' }}
                      inputMode="decimal"
                      value={entry?.net ?? ''}
                      disabled={disabled || !on}
                      placeholder="0.00"
                      aria-label={`What it gives back for ${line.description}, before VAT`}
                      onChange={(e) => setEntry(line, { net: e.target.value })}
                    />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <label style={{ display: 'flex', gap: '0.375rem', alignItems: 'center', marginTop: '0.375rem' }}>
        <input type="checkbox" checked={extraOn} disabled={disabled} onChange={(e) => setExtraOn(e.target.checked)} />
        It also gives money back for something that is not on the order
      </label>
      {extraOn && (
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', marginTop: '0.375rem' }}>
          <input
            style={{ ...input, width: 'auto', minWidth: 220 }}
            value={extra.description}
            onChange={(e) => setExtra((current) => ({ ...current, description: e.target.value }))}
            placeholder="What it is for, e.g. Goodwill"
            aria-label="What the rest of the credit is for"
            maxLength={200}
            disabled={disabled}
          />
          <input
            style={{ ...input, width: '7rem', textAlign: 'right' }}
            inputMode="decimal"
            value={extra.net}
            onChange={(e) => setExtra((current) => ({ ...current, net: e.target.value }))}
            placeholder="0.00"
            aria-label="What it gives back for that, before VAT"
            disabled={disabled}
          />
          <span style={muted}>before VAT, at</span>
          <input
            style={{ ...input, width: '4.5rem', textAlign: 'right' }}
            inputMode="decimal"
            value={extra.taxRatePercent}
            onChange={(e) => setExtra((current) => ({ ...current, taxRatePercent: e.target.value }))}
            aria-label="The VAT rate on that, in per cent"
            disabled={disabled}
          />
          <span style={muted}>% VAT</span>
        </div>
      )}
      <div style={{ marginTop: '0.375rem', fontWeight: differs ? 600 : undefined }}>
        {totals ? (
          <>
            Those come to <Money value={totals.total} currency={currency} /> ({formatMoney(totals.net, currency)} plus{' '}
            {formatMoney(totals.tax, currency)} VAT)
          </>
        ) : (
          'Tick what it gives money back for.'
        )}
        {statedTotal !== null && (
          <>
            {' · '}their credit note: <Money value={String(Math.abs(Number(statedTotal)))} currency={currency} />
            {differs ? ' - they do not agree yet.' : ''}
          </>
        )}
      </div>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', marginTop: '0.375rem' }}>
        <select
          style={{ ...input, width: 'auto' }}
          value={returnId}
          onChange={(e) => setReturnId(e.target.value)}
          aria-label="Whether it is the credit a return was waiting for"
          disabled={disabled}
        >
          <option value="">A credit on its own (an overcharge, a price put right)</option>
          {returns.map((r) => (
            <option key={r.id} value={r.id}>
              The credit for return {r.number} ({formatMoney(r.creditExpected, r.currency)} expected)
            </option>
          ))}
        </select>
        {!returnId && (
          <input
            style={{ ...input, width: 'auto', minWidth: 220 }}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="What it is for (optional)"
            aria-label="What the credit note is for, in a few words"
            maxLength={500}
            disabled={disabled}
          />
        )}
      </div>
      <div style={{ ...muted, marginTop: '0.25rem' }}>
        {returnId
          ? 'Filing it marks that return credited, and the return sends the credit to the books.'
          : 'Filing it records the credit against those lines and sends it to the books, where the site has them.'}
      </div>
    </div>
  )
}
