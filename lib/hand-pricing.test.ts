import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db/prisma', () => ({ prisma: {} }))

import { handSurcharge } from './hand-pricing'

// A supplier charging a flat sum per furniture item under their threshold, and
// per chair and per sofa seat on every order - counted on every line, sale or not.
const rates = [
  { categoryKey: 'furniture', ratePerUnit: '40', allLines: true, always: false },
  { categoryKey: 'seating', ratePerUnit: '7', allLines: true, always: true },
  { categoryKey: 'soft seating (2 seats)', ratePerUnit: '60', allLines: true, always: true },
]

describe('handSurcharge', () => {
  it('charges a furniture line typed by hand while the order is under the threshold', () => {
    const lines = [{ code: 'DESK1', qty: '1', unitCost: '84' }]
    expect(handSurcharge(lines, [{ category: 'Furniture' }], new Set(), '0', '300', rates)).toBe('40.00')
  })

  it('caps the threshold charge at the shortfall', () => {
    const lines = [{ code: 'DESK1', qty: '3', unitCost: '84' }]
    // £252 of goods: 3 x £40 = £120, capped at the £48 to reach £300.
    expect(handSurcharge(lines, [{ category: 'Furniture' }], new Set(), '0', '300', rates)).toBe('48.00')
  })

  it('stops the threshold charge once goods and carriage reach the threshold', () => {
    const lines = [{ code: 'DESK1', qty: '3', unitCost: '84' }]
    expect(handSurcharge(lines, [{ category: 'Furniture' }], new Set(), '48', '300', rates)).toBe('0.00')
  })

  it('always charges chairs and sofa seats, however big the order', () => {
    const lines = [
      { code: 'DESK1', qty: '10', unitCost: '84' },
      { code: 'CHAIR', qty: '4', unitCost: '50' },
      { code: 'SOFA2', qty: '1', unitCost: '300' },
    ]
    const listed = [{ category: 'Furniture' }, { category: 'Seating' }, { category: 'Soft seating (2 seats)' }]
    expect(handSurcharge(lines, listed, new Set(), '0', '300', rates)).toBe('88.00')
  })

  it('charges nothing on a line no price list names', () => {
    const lines = [{ code: 'MYSTERY', qty: '1', unitCost: '10' }]
    expect(handSurcharge(lines, [null], new Set(), '0', '300', rates)).toBe('0.00')
  })

  it('counts a sale-only rate only on lines under a sale code', () => {
    const saleOnly = [{ categoryKey: 'furniture', ratePerUnit: '40', allLines: false, always: false }]
    const lines = [
      { code: 'DESK1', qty: '1', unitCost: '50' },
      { code: 'DD-DESK1', qty: '1', unitCost: '40' },
    ]
    const listed = [{ category: 'Furniture' }, { category: 'Furniture' }]
    expect(handSurcharge(lines, listed, new Set(['DD-DESK1']), '0', '300', saleOnly)).toBe('40.00')
  })

  it('treats a blank quantity or cost as nothing rather than failing', () => {
    const lines = [{ code: 'DESK1', qty: '', unitCost: '' }]
    expect(handSurcharge(lines, [{ category: 'Furniture' }], new Set(), '', '300', rates)).toBe('0.00')
  })
})
