import { NextRequest, NextResponse } from 'next/server'
import { getSessionFromCookie } from '@/lib/auth/session'
import { errorResponse } from '@/lib/utils'
import { getPoAccess } from '@/modules/purchase-orders/lib/permissions'
import { getCreditNote } from '@/modules/purchase-orders/lib/credit-notes'
import { sendCreditNoteToBooks } from '@/modules/purchase-orders/lib/book-handoff'
import { recordAudit } from '@/modules/purchase-orders/lib/audit'

type Params = { params: Promise<{ id: string }> }

/**
 * POST - send this credit note to the books, or try again.
 *
 * Only a credit note on its own: one that settled a return went to the books
 * as that return's credit, and the return's own button is the one to press.
 * The books' side is idempotent on the number it was filed under, so pressing
 * this twice records nothing twice.
 */
export async function POST(_request: NextRequest, { params }: Params) {
  const user = await getSessionFromCookie()
  if (!user) return errorResponse('Not authenticated', 401)
  const access = await getPoAccess(user)
  if (!access.canBills) return errorResponse('Forbidden', 403)

  const { id } = await params
  const note = await getCreditNote(id)
  if (!note) return errorResponse('That credit note is not here any more.', 404)
  if (note.returnId) {
    return errorResponse(`This is the credit for return ${note.returnNumber ?? ''}. Send it from the return.`, 409)
  }

  const { outcome } = await sendCreditNoteToBooks(id)
  await recordAudit('credit-note', id, 'credit-note.books', { ok: outcome.ok, message: outcome.message.slice(0, 300) }, user.id)
  return NextResponse.json({ ok: true, books: outcome })
}
