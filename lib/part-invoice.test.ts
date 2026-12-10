import { describe, expect, it } from 'vitest'

import { matchPartInvoice, partInvoiceMiss, partInvoiceNote, type PartInvoiceLine } from '@/modules/purchase-orders/lib/part-invoice'

// A three-line order where the supplier invoices what they have now and the
// rest when it arrives. Figures are a real order's prices (numbers only).
const ORDER: PartInvoiceLine[] = [
  { orderLineId: 'pedestal', left: 1, unitCost: '93.0000', taxRatePercent: '20' },
  { orderLineId: 'cupboard', left: 2, unitCost: '89.0000', taxRatePercent: '20' },
  { orderLineId: 'extra', left: 1, unitCost: '31.0800', taxRatePercent: '20' },
]
const NO_CHARGES = { carriageAmount: '0', surchargeAmount: '0' }

describe('matchPartInvoice', () => {
  it('finds the lines a part invoice covers from its total', () => {
    // 93 + 2 x 89 = 271.00 net, 54.20 VAT.
    expect(matchPartInvoice(ORDER, '325.20', NO_CHARGES)).toEqual({
      kind: 'match',
      ticks: [
        { lineId: 'pedestal', qty: '1' },
        { lineId: 'cupboard', qty: '2' },
      ],
      withCharges: false,
    })
  })

  it('finds the rest when the second invoice comes', () => {
    const rest = ORDER.map((line) => ({ ...line, left: line.orderLineId === 'extra' ? 1 : 0 }))
    expect(matchPartInvoice(rest, '37.30', NO_CHARGES)).toEqual({
      kind: 'match',
      ticks: [{ lineId: 'extra', qty: '1' }],
      withCharges: false,
    })
  })

  it('takes part of a line’s quantity', () => {
    // One cupboard and the pedestal: 182.00 net.
    expect(matchPartInvoice(ORDER, '218.40', NO_CHARGES)).toMatchObject({
      kind: 'match',
      ticks: [
        { lineId: 'pedestal', qty: '1' },
        { lineId: 'cupboard', qty: '1' },
      ],
    })
  })

  it('allows a supplier’s penny of rounding', () => {
    expect(matchPartInvoice(ORDER, '325.21', NO_CHARGES).kind).toBe('match')
    expect(matchPartInvoice(ORDER, '325.30', NO_CHARGES).kind).toBe('none')
  })

  it('puts the order’s carriage on the first invoice when their total says so', () => {
    // 271.00 + 15.00 carriage = 286.00 net, 57.20 VAT.
    expect(matchPartInvoice(ORDER, '343.20', { carriageAmount: '15.00', surchargeAmount: '0' })).toMatchObject({
      kind: 'match',
      withCharges: true,
    })
  })

  it('still finds a first invoice that left the carriage off', () => {
    expect(matchPartInvoice(ORDER, '325.20', { carriageAmount: '15.00', surchargeAmount: '0' })).toMatchObject({
      kind: 'match',
      withCharges: false,
    })
  })

  it('will not choose between two lines at the same price', () => {
    const twins: PartInvoiceLine[] = [
      { orderLineId: 'a', left: 1, unitCost: '50', taxRatePercent: '20' },
      { orderLineId: 'b', left: 1, unitCost: '50', taxRatePercent: '20' },
    ]
    expect(matchPartInvoice(twins, '60.00', NO_CHARGES)).toEqual({ kind: 'ambiguous' })
  })

  it('says nothing fits an extra charge', () => {
    expect(matchPartInvoice(ORDER, '999.99', NO_CHARGES)).toEqual({ kind: 'none' })
  })

  it('says nothing fits an unreadable total', () => {
    expect(matchPartInvoice(ORDER, null, NO_CHARGES)).toEqual({ kind: 'none' })
    expect(matchPartInvoice(ORDER, 'abc', NO_CHARGES)).toEqual({ kind: 'none' })
  })

  it('finds whole lines on an order too big to try unit by unit', () => {
    // 1 + 2 desks, 11 cable baskets, 16 chairs, 16 pedestals - 20,808 ways to
    // split it unit by unit, which used to give up. Their invoice covers
    // everything but the chairs: 3,860.00 net, 4,632.00 with VAT.
    const order: PartInvoiceLine[] = [
      { orderLineId: 'desk4', left: 1, unitCost: '600.0000', taxRatePercent: '20' },
      { orderLineId: 'desk6', left: 2, unitCost: '850.0000', taxRatePercent: '20' },
      { orderLineId: 'basket', left: 11, unitCost: '40.0000', taxRatePercent: '20' },
      { orderLineId: 'chair', left: 16, unitCost: '120.0000', taxRatePercent: '20' },
      { orderLineId: 'pedestal', left: 16, unitCost: '70.0000', taxRatePercent: '20' },
    ]
    expect(matchPartInvoice(order, '4632.00', NO_CHARGES)).toEqual({
      kind: 'match',
      ticks: [
        { lineId: 'desk4', qty: '1' },
        { lineId: 'desk6', qty: '2' },
        { lineId: 'basket', qty: '11' },
        { lineId: 'pedestal', qty: '16' },
      ],
      withCharges: false,
    })
  })

  it('gives up rather than guess on an enormous order', () => {
    const big = Array.from({ length: 12 }, (_, i) => ({ orderLineId: `l${i}`, left: 3, unitCost: '10', taxRatePercent: '20' }))
    expect(matchPartInvoice(big, '12.00', NO_CHARGES)).toEqual({ kind: 'too-many' })
  })
})

describe('partInvoiceNote', () => {
  it('says what the bill holds and that the rest is still to come', () => {
    const note = partInvoiceNote(
      'PO-1',
      [
        { orderLineId: 'pedestal', description: 'Pedestal' },
        { orderLineId: 'cupboard', description: 'Cupboard' },
      ],
      [
        { lineId: 'pedestal', qty: '1' },
        { lineId: 'cupboard', qty: '2' },
      ],
    )
    expect(note).toContain('1 x Pedestal; 2 x Cupboard')
    expect(note).toContain('The rest of PO-1 stays to be invoiced')
  })
})

describe('partInvoiceMiss', () => {
  it('explains why a person has to choose', () => {
    expect(partInvoiceMiss({ kind: 'ambiguous' })).toContain('More than one set')
    expect(partInvoiceMiss({ kind: 'none' })).toContain('No set of lines')
    expect(partInvoiceMiss({ kind: 'match', ticks: [], withCharges: false })).toBe('')
  })
})
