import { escapeHtml } from '@/lib/email/blocks'

/**
 * A supplier's standing delivery instructions, as the paragraph that goes in the
 * order email - or nothing at all where the supplier has none.
 *
 * Read from the supplier record when the email goes, not frozen onto the order,
 * because it is a standing instruction rather than a fact about one purchase:
 * "ring the site before delivering", "no pallets after three", "please do not
 * send this with the courier who keeps losing things". Changing it should change
 * the next email, amendments to older orders included.
 *
 * Built here, as markup, and declared as a rawTag on both order templates - the
 * same reason as the supplier link: a template holding "Delivery instructions:"
 * around a bare tag would send the heading with nothing under it to every
 * supplier who has none. Every line is escaped, since it is whatever somebody
 * typed into the supplier form, and the line breaks they typed are kept.
 */
export function deliveryInstructionsHtml(text: string | null | undefined): string {
  const lines = (text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  if (!lines.length) return ''
  return `<p><strong>Delivery instructions:</strong><br />${lines.map((line) => escapeHtml(line)).join('<br />')}</p>`
}
