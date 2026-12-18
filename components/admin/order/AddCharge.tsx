'use client'

import { useState } from 'react'
import { extraChargeProblem } from '@/modules/purchase-orders/lib/credit-note-figures'
import { input, muted } from '../ui'

// Putting a charge on an order that has already gone out: a delivery charge or
// a surcharge the supplier invoiced that nobody ordered. It becomes a line of
// the order (lib/order-charges.ts), so the order says what it really cost and
// the invoice for it has a line to be filed against.

export type NewCharge = { description: string; net: string; taxRatePercent: string; note: string | null }

export function AddCharge({
  defaultRate,
  onAdd,
}: {
  /** The order's own VAT rate, the usual one for a delivery charge. */
  defaultRate: string
  /** Puts it on; resolves to an error to show, or null once it is on. */
  onAdd: (charge: NewCharge) => Promise<string | null>
}) {
  const [open, setOpen] = useState(false)
  const [description, setDescription] = useState('')
  const [net, setNet] = useState('')
  const [rate, setRate] = useState(defaultRate)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!open) {
    return (
      <div style={{ marginTop: '0.5rem' }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(true)}>
          Add a charge
        </button>
        <span style={{ ...muted, marginLeft: '0.5rem' }}>Something they have invoiced that is not on the order, such as delivery.</span>
      </div>
    )
  }

  const problem = extraChargeProblem({ description, net, taxRatePercent: rate })

  async function save() {
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    setError(null)
    const failed = await onAdd({ description: description.trim(), net: net.trim(), taxRatePercent: rate.trim(), note: note.trim() || null })
    setBusy(false)
    if (failed) {
      setError(failed)
      return
    }
    setOpen(false)
    setDescription('')
    setNet('')
    setNote('')
  }

  return (
    <div style={{ marginTop: '0.5rem' }}>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          style={{ ...input, width: 'auto', minWidth: 200 }}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="What it is for, e.g. Delivery"
          aria-label="What the charge is for"
          maxLength={200}
          disabled={busy}
        />
        <input
          style={{ ...input, width: '7rem', textAlign: 'right' }}
          inputMode="decimal"
          value={net}
          onChange={(e) => setNet(e.target.value)}
          placeholder="0.00"
          aria-label="The charge before VAT"
          disabled={busy}
        />
        <span style={muted}>before VAT, at</span>
        <input
          style={{ ...input, width: '4.5rem', textAlign: 'right' }}
          inputMode="decimal"
          value={rate}
          onChange={(e) => setRate(e.target.value)}
          aria-label="The VAT rate on the charge, in per cent"
          disabled={busy}
        />
        <span style={muted}>% VAT</span>
        <input
          style={{ ...input, width: 'auto', minWidth: 200 }}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Why (optional), e.g. their invoice 1234"
          aria-label="Why the charge is going on"
          maxLength={500}
          disabled={busy}
        />
      </div>
      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.375rem', alignItems: 'center' }}>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()} disabled={busy || problem !== null}>
          {busy ? 'Adding…' : 'Add it to the order'}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(false)} disabled={busy}>
          Cancel
        </button>
        <span style={muted}>Nothing is sent to the supplier. Their invoice for it can then be filed against it.</span>
      </div>
      {error && <div style={{ ...muted, color: 'var(--color-danger)', marginTop: '0.25rem' }}>{error}</div>}
    </div>
  )
}
