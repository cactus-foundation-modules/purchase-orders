import { describe, expect, it } from 'vitest'
import { deliveryInstructionsHtml } from '@/modules/purchase-orders/lib/delivery-instructions-email'

describe('deliveryInstructionsHtml', () => {
  it('is nothing at all for a supplier with no instructions, so no heading goes out on its own', () => {
    expect(deliveryInstructionsHtml(null)).toBe('')
    expect(deliveryInstructionsHtml(undefined)).toBe('')
    expect(deliveryInstructionsHtml('   \n  \r\n ')).toBe('')
  })

  it('puts the instruction under its own heading', () => {
    expect(deliveryInstructionsHtml('Ring the site before delivering.')).toBe(
      '<p><strong>Delivery instructions:</strong><br />Ring the site before delivering.</p>',
    )
  })

  it('keeps the line breaks somebody typed and drops the blank lines between them', () => {
    expect(deliveryInstructionsHtml('No pallets after 3pm.\r\n\r\n  Ring first.  ')).toBe(
      '<p><strong>Delivery instructions:</strong><br />No pallets after 3pm.<br />Ring first.</p>',
    )
  })

  it('escapes what was typed, because it is merged into the email as markup', () => {
    expect(deliveryInstructionsHtml('Gate code <1234> & "ring"')).not.toContain('<1234>')
    expect(deliveryInstructionsHtml('Gate code <1234> & "ring"')).toContain('&lt;1234&gt; &amp;')
  })
})
