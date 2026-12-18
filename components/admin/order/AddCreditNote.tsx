'use client'

import { useCallback, useState } from 'react'
import type { PoCreditNote } from '@/modules/purchase-orders/lib/types'
import { PaperworkCreditNote, type CreditFields } from '../PaperworkCreditNote'
import { Field, input, localToday, muted } from '../ui'

// A supplier's credit note that never came by email - it came in the post, was
// handed over with a collection, or was downloaded from their own site - typed
// in on the order it belongs to. The lines it credits are ticked exactly as
// they are for an emailed one on the Paperwork list (the same table, the same
// checks behind it), and the scan goes on the shelf beside it where there is
// one.

const ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp'

/** "-120.00" off a credit note, or "120", as the amount the server takes. */
function plainAmount(value: string): string | null {
  const trimmed = value.trim().replace(/[£$€,\s]/g, '')
  if (trimmed === '' || !Number.isFinite(Number(trimmed))) return null
  return Math.abs(Number(trimmed)).toFixed(2)
}

export function AddCreditNote({
  orderId,
  orderNumber,
  onFiled,
}: {
  orderId: string
  orderNumber: string
  /** The order's credit notes, as they stand with this one filed, and anything
   *  about it worth a second look. */
  onFiled: (creditNotes: PoCreditNote[], flag: string | null) => void
}) {
  const [open, setOpen] = useState(false)
  // Bumped after each filing, so the next one starts on a clean table.
  const [round, setRound] = useState(0)
  const [file, setFile] = useState<File | null>(null)
  const [number, setNumber] = useState('')
  const [creditDate, setCreditDate] = useState(localToday)
  const [total, setTotal] = useState('')
  // Their total as the table is told it: only once the box is left, so the
  // table is not reloaded with every key pressed.
  const [settledTotal, setSettledTotal] = useState<string | null>(null)
  const [fields, setFields] = useState<CreditFields | null>(null)
  const [reading, setReading] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onChange = useCallback((next: CreditFields | null) => setFields(next), [])

  function reset() {
    setFile(null)
    setNumber('')
    setCreditDate(localToday())
    setTotal('')
    setSettledTotal(null)
    setFields(null)
    setReading(null)
    setError(null)
    setRound((r) => r + 1)
  }

  // Reading the file is a guess and is treated as one: it only fills a box that
  // is still empty, and every box stays editable.
  async function choose(chosen: File | null) {
    setFile(chosen)
    setReading(null)
    if (!chosen) return
    setReading('Reading it…')
    const nothing = 'Nothing could be read off that one, so the boxes are yours to fill in. It will still be attached.'
    try {
      const body = new FormData()
      body.append('file', chosen)
      body.append('orderNumber', orderNumber)
      const res = await fetch('/api/m/purchase-orders/admin/bills/scan', { method: 'POST', body })
      const data = (await res.json().catch(() => ({}))) as {
        guess?: { reference?: string | null; date?: string | null; total?: string | null }
      }
      const guess = res.ok ? data.guess : null
      const filled: string[] = []
      if (guess?.reference && !number.trim()) {
        setNumber(guess.reference)
        filled.push('their credit note number')
      }
      if (guess?.date) {
        setCreditDate(guess.date)
        filled.push('the date')
      }
      const read = guess?.total ? plainAmount(guess.total) : null
      if (read && !total.trim()) {
        setTotal(read)
        setSettledTotal(read)
        filled.push('their total')
      }
      setReading(filled.length ? `Read ${filled.join(', ')} off the file. Worth a glance before you file it.` : nothing)
    } catch {
      setReading(nothing)
    }
  }

  if (!open) {
    return (
      <div style={{ marginTop: '0.5rem' }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(true)}>
          Enter a credit note
        </button>
        <span style={{ ...muted, marginLeft: '0.5rem' }}>
          For one that came by post or was handed over. Emailed ones turn up on the Paperwork list.
        </span>
      </div>
    )
  }

  const typedTotal = total.trim() === '' ? null : plainAmount(total)
  const missing = !number.trim()
    ? 'Put in their credit note number.'
    : !creditDate
      ? 'Put in the date on it.'
      : total.trim() !== '' && typedTotal === null
        ? 'Their total does not look right.'
        : fields === null
          ? 'Tick what it gives money back for.'
          : null

  async function save() {
    if (missing || !fields) {
      setError(missing)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const body = new FormData()
      if (file) body.append('file', file)
      body.append('number', number.trim())
      body.append('creditDate', creditDate)
      if (typedTotal) body.append('statedTotal', typedTotal)
      body.append('credit', JSON.stringify(fields))
      const res = await fetch(`/api/m/purchase-orders/admin/orders/${orderId}/credit-notes`, { method: 'POST', body })
      const data = (await res.json().catch(() => ({}))) as {
        error?: string
        flag?: string | null
        creditNotes?: PoCreditNote[]
      }
      if (!res.ok || !data.creditNotes) {
        setError(data.error ?? 'That did not work. Try again.')
        return
      }
      onFiled(data.creditNotes, data.flag ?? null)
      reset()
      setOpen(false)
    } catch {
      setError('That did not work. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ marginTop: '0.75rem', paddingTop: '0.75rem', borderTop: '1px solid var(--color-border)' }}>
      <h3 style={{ margin: '0 0 0.5rem', fontSize: 'var(--text-base)' }}>Enter their credit note</h3>
      <div style={{ display: 'grid', gap: '0.5rem', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 12rem), 1fr))' }}>
        <Field label="Their copy" hint="A PDF or a photo. Optional, but it is the proof.">
          <input
            type="file"
            accept={ACCEPT}
            disabled={busy}
            onChange={(e) => void choose(e.target.files?.[0] ?? null)}
            aria-label="Their credit note, as a file"
          />
        </Field>
        <Field label="Their credit note number">
          <input style={input} value={number} onChange={(e) => setNumber(e.target.value)} maxLength={120} disabled={busy} />
        </Field>
        <Field label="Dated">
          <input
            type="date"
            style={input}
            value={creditDate}
            max={localToday()}
            onChange={(e) => setCreditDate(e.target.value)}
            disabled={busy}
          />
        </Field>
        <Field label="Their total" hint="With VAT, as printed. Optional: given, the lines are checked against it.">
          <input
            style={{ ...input, textAlign: 'right' }}
            inputMode="decimal"
            value={total}
            placeholder="0.00"
            onChange={(e) => setTotal(e.target.value)}
            onBlur={() => setSettledTotal(plainAmount(total))}
            disabled={busy}
          />
        </Field>
      </div>
      {reading && <div style={{ ...muted, marginTop: '0.25rem' }} role="status">{reading}</div>}
      <PaperworkCreditNote key={round} orderId={orderId} statedTotal={settledTotal} disabled={busy} onChange={onChange} />
      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()} disabled={busy || missing !== null}>
          {busy ? 'Filing…' : 'File it'}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => {
            reset()
            setOpen(false)
          }}
          disabled={busy}
        >
          Cancel
        </button>
        {missing && <span style={muted}>{missing}</span>}
      </div>
      {error && <div style={{ ...muted, color: 'var(--color-danger)', marginTop: '0.25rem' }} role="alert">{error}</div>}
    </div>
  )
}
