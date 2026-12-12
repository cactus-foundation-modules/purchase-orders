import { describe, expect, it } from 'vitest'
import type { PoSupplier } from '@/modules/purchase-orders/lib/types'
import { supplierForProduct } from './form'

const supplier = (over: Partial<PoSupplier>): PoSupplier =>
  ({ id: 'x', name: 'X', nameKey: 'x', shopSupplierName: null, status: 'ENABLED', ...over }) as PoSupplier

const suppliers = [
  supplier({ id: 'dams', name: 'DAMS', nameKey: 'dams' }),
  supplier({ id: 'acme', name: 'Acme Office Ltd', nameKey: 'acme office ltd', shopSupplierName: 'Acme' }),
  supplier({ id: 'old', name: 'Gone Ltd', nameKey: 'gone ltd', status: 'DISABLED' }),
]

describe('supplierForProduct', () => {
  it('matches the supplier by name, ignoring case and spacing', () => {
    expect(supplierForProduct(suppliers, 'DAMS')?.id).toBe('dams')
    expect(supplierForProduct(suppliers, '  dams ')?.id).toBe('dams')
    expect(supplierForProduct(suppliers, 'Acme  Office   LTD')?.id).toBe('acme')
  })

  it('matches the shop supplier a purchase-order supplier is linked to', () => {
    expect(supplierForProduct(suppliers, 'acme')?.id).toBe('acme')
  })

  it('never picks a supplier that cannot be ordered from', () => {
    expect(supplierForProduct(suppliers, 'Gone Ltd')).toBeNull()
  })

  it('finds nobody for a product with no supplier or an unknown one', () => {
    expect(supplierForProduct(suppliers, null)).toBeNull()
    expect(supplierForProduct(suppliers, '   ')).toBeNull()
    expect(supplierForProduct(suppliers, 'Someone Else')).toBeNull()
  })
})
