'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { readBooksOutcome } from '@/modules/purchase-orders/lib/books-outcome'
import type { PoCreditNote } from '@/modules/purchase-orders/lib/types'
import { card, formatDay, Money, muted, table, td, tdRight, th, thRight } from '../ui'
import { AddCreditNote } from './AddCreditNote'

/**
 * The supplier's credit notes on this order: what each came to, what it was
 * for, and whether the books have it. A credit note that settled a return
 * says so and points at the return, which is the one that carried the money
 * to the books. Where whoever is looking may file one, it also takes a credit
 * note that came by post; otherwise it draws nothing on an order with none,
 * which is nearly all of them.
 */
export function CreditNotesCard({
  orderId,
  orderNumber,
  returnsBase,
  canSendToBooks,
  onFiled,
}: {
  orderId: string
  orderNumber: string
  returnsBase: string
  canSendToBooks: boolean
  /** Null unless whoever is looking may file a credit note. Called once one is
   *  filed here, so the order's lines show what has come back. */
  onFiled: (() => void) | null
}) {
  const [notes, setNotes] = useState<PoCreditNote[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let live = true
    fetch(`/api/m/purchase-orders/admin/orders/${orderId}/credit-notes`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { creditNotes?: PoCreditNote[] } | null) => {
        if (live && data) setNotes(data.creditNotes ?? [])
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [orderId, version])

  const sendToBooks = useCallback(async (id: string) => {
    setBusy(id)
    setMessage(null)
    try {
      const res = await fetch(`/api/m/purchase-orders/admin/credit-notes/${id}/books`, { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      setMessage(res.ok ? (data.books?.message ?? 'Sent.') : (data.error ?? 'That did not work. Try again.'))
      setVersion((v) => v + 1)
    } finally {
      setBusy(null)
    }
  }, [])

  if (notes.length === 0 && !onFiled) return null

  return (
    <div style={card}>
      <h2 style={{ margin: '0 0 0.75rem', fontSize: 'var(--text-lg)' }}>Credit notes</h2>
      {message && <p style={{ margin: '0 0 0.5rem' }} role="status">{message}</p>}
      {notes.length === 0 && <p style={{ ...muted, margin: 0 }}>None from the supplier on this order.</p>}
      {notes.length > 0 && (
      <div style={{ overflowX: 'auto' }}>
        <table style={table}>
          <thead>
            <tr>
              <th style={th}>Their credit note</th>
              <th style={th}>Dated</th>
              <th style={th}>For</th>
              <th style={th}>The books</th>
              <th style={thRight}>Total</th>
            </tr>
          </thead>
          <tbody>
            {notes.map((note) => {
              const books = readBooksOutcome(note.booksOutcome)
              return (
                <tr key={note.id}>
                  <td style={td}>
                    {note.file ? (
                      <a href={note.file.url} target="_blank" rel="noreferrer" style={{ color: 'var(--color-primary)' }}>
                        {note.supplierCreditNumber}
                      </a>
                    ) : (
                      note.supplierCreditNumber
                    )}
                  </td>
                  <td style={td}>{formatDay(note.creditDate)}</td>
                  <td style={td}>
                    {note.returnId ? (
                      <>
                        The credit for return{' '}
                        <Link href={`${returnsBase}/${note.returnId}`} style={{ color: 'var(--color-primary)' }}>
                          {note.returnNumber ?? 'on this order'}
                        </Link>
                      </>
                    ) : (
                      note.reason || <span style={muted}>A credit on its own</span>
                    )}
                    {note.lines.map((line) => (
                      <div key={line.id} style={muted}>
                        {line.qty ? `${Number(line.qty)} x ` : ''}
                        {line.description}: <Money value={line.netAmount} currency={note.currency} />
                      </div>
                    ))}
                  </td>
                  <td style={td}>
                    {note.returnId ? (
                      <span style={muted}>Sent with the return</span>
                    ) : note.posted ? (
                      'In the books'
                    ) : (
                      <>
                        <span style={muted}>{books?.message ?? 'Not sent yet'}</span>
                        {canSendToBooks && (
                          <div>
                            <button
                              className="btn btn-secondary btn-sm"
                              disabled={busy !== null}
                              onClick={() => void sendToBooks(note.id)}
                              style={{ marginTop: '0.25rem' }}
                            >
                              {books ? 'Try the books again' : 'Send to the books'}
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </td>
                  <td style={tdRight}>
                    <Money value={note.total} currency={note.currency} />
                    <div style={muted}>
                      <Money value={note.taxAmount} currency={note.currency} /> VAT
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      )}
      {onFiled && (
        <AddCreditNote
          orderId={orderId}
          orderNumber={orderNumber}
          onFiled={(filed, flag) => {
            setNotes(filed)
            setMessage(flag ? `Filed. ${flag}` : 'Filed.')
            onFiled()
          }}
        />
      )}
    </div>
  )
}
