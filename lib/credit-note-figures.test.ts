import { describe, expect, it } from 'vitest'
import { chargeRefusal } from './lifecycle'
import {
  creditBooksNumber,
  creditLineProblem,
  creditLineTax,
  creditTotals,
  extraChargeProblem,
  lineNetFor,
  splitGross,
} from './credit-note-figures'

describe('splitGross', () => {
  it('splits a gross amount into net and VAT that add back to it exactly', () => {
    expect(splitGross('120.00', '20')).toEqual({ net: '100.00', tax: '20.00', total: '120.00' })
    const odd = splitGross('99.99', '20')!
    expect(Number(odd.net) + Number(odd.tax)).toBeCloseTo(99.99, 10)
    expect(odd).toEqual({ net: '83.33', tax: '16.66', total: '99.99' })
  })

  it('takes a bracketed or negative total as the same money', () => {
    expect(splitGross('-60', '20')).toEqual({ net: '50.00', tax: '10.00', total: '60.00' })
  })

  it('puts nothing to VAT at a zero rate', () => {
    expect(splitGross('45.10', '0')).toEqual({ net: '45.10', tax: '0.00', total: '45.10' })
    expect(splitGross('45.10', null)).toEqual({ net: '45.10', tax: '0.00', total: '45.10' })
  })

  it('refuses nothing, zero and words', () => {
    expect(splitGross(null, '20')).toBeNull()
    expect(splitGross('', '20')).toBeNull()
    expect(splitGross('0', '20')).toBeNull()
    expect(splitGross('lots', '20')).toBeNull()
  })
})

describe('extraChargeProblem', () => {
  it('needs a description, an amount and a sensible rate', () => {
    expect(extraChargeProblem({ description: 'Delivery', net: '25', taxRatePercent: '20' })).toBeNull()
    expect(extraChargeProblem({ description: ' ', net: '25', taxRatePercent: '20' })).toMatch(/what the extra charge is for/)
    expect(extraChargeProblem({ description: 'Delivery', net: '0', taxRatePercent: '20' })).toMatch(/amount/)
    expect(extraChargeProblem({ description: 'Delivery', net: '25', taxRatePercent: '-1' })).toMatch(/VAT rate/)
  })
})

describe('creditBooksNumber', () => {
  it('keeps two suppliers’ identical numbers apart', () => {
    expect(creditBooksNumber(' CN-1001 ', 'PO-00086')).toBe('CN-1001 (PO-00086)')
    expect(creditBooksNumber('CN-1001', 'PO-00090')).not.toBe(creditBooksNumber('CN-1001', 'PO-00086'))
  })
})

describe('credit note lines', () => {
  it('works the VAT out line by line, each at its own rate', () => {
    expect(creditLineTax('30.00', '20')).toBe('6.00')
    expect(creditLineTax('10.00', '0')).toBe('0.00')
    expect(creditTotals([{ net: '30', taxRatePercent: '20' }, { net: '10', taxRatePercent: '0' }])).toEqual({ net: '40.00', tax: '6.00', total: '46.00' })
  })

  it('prices part of a line at what the order paid for it, discount and all', () => {
    // 4 at £25 less 10% = £90 on the order: one of them is £22.50.
    expect(lineNetFor('1', { qty: '4', lineTotal: '90.00' })).toBe('22.50')
    expect(lineNetFor('4', { qty: '4', lineTotal: '90.00' })).toBe('90.00')
    expect(lineNetFor('x', { qty: '4', lineTotal: '90.00' })).toBe('0.00')
  })

  it('refuses a line with nothing to say what it is, no money, or a silly quantity', () => {
    const ok = { orderLineId: null, description: 'Goodwill', qty: null, net: '5', taxRatePercent: '20' }
    expect(creditLineProblem(ok)).toBeNull()
    expect(creditLineProblem({ ...ok, description: ' ' })).toMatch(/what each thing/)
    expect(creditLineProblem({ ...ok, net: '0' })).toMatch(/before VAT/)
    expect(creditLineProblem({ ...ok, qty: '-1' })).toMatch(/quantity/)
  })
})

describe('chargeRefusal', () => {
  it('takes a charge on an order that has gone out, and nowhere else', () => {
    for (const status of ['SENT', 'ACKNOWLEDGED', 'PART_RECEIVED', 'RECEIVED', 'PENDING_CLOSE', 'ON_HOLD'] as const) {
      expect(chargeRefusal(status)).toBeNull()
    }
    expect(chargeRefusal('DRAFT')).toMatch(/edit it/)
    expect(chargeRefusal('CLOSED')).toMatch(/Reopen it first/)
    expect(chargeRefusal('CANCELLED')).toMatch(/cannot take a charge/)
  })
})
