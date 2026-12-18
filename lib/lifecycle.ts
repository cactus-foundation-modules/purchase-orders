import type { PoStatus } from './types'
import type { PoAccess } from './permissions'

// Every status change in this module comes through here. One table, one guard,
// and every transition written to the audit log by the caller - which is the
// only way a state machine stays honest once six screens are pushing at it.

export type PoTransition =
  | 'submit'      // draft -> awaiting approval
  | 'approve'
  | 'reject'      // awaiting approval -> draft, with a note
  | 'send'
  | 'acknowledge'
  | 'hold'
  | 'resume'
  | 'close'
  | 'reopen'
  | 'cancel'

type Rule = {
  from: readonly PoStatus[]
  to: PoStatus
  /** Which permission the transition needs. */
  needs: keyof Pick<PoAccess, 'canCreate' | 'canApprove' | 'canReceive'>
  label: string
}

// `send` deliberately accepts APPROVED and DRAFT alike: an order that never
// needed approving goes straight out, and requiring a pointless approval step on
// a site that switched approvals off would be a fine way to make people stop
// using the module.
export const TRANSITIONS: Record<PoTransition, Rule> = {
  submit: { from: ['DRAFT'], to: 'AWAITING_APPROVAL', needs: 'canCreate', label: 'Submitted for approval' },
  approve: { from: ['AWAITING_APPROVAL'], to: 'APPROVED', needs: 'canApprove', label: 'Approved' },
  reject: { from: ['AWAITING_APPROVAL'], to: 'DRAFT', needs: 'canApprove', label: 'Sent back to draft' },
  send: { from: ['DRAFT', 'APPROVED'], to: 'SENT', needs: 'canCreate', label: 'Sent to supplier' },
  acknowledge: { from: ['SENT'], to: 'ACKNOWLEDGED', needs: 'canCreate', label: 'Acknowledged by supplier' },
  hold: {
    from: ['DRAFT', 'AWAITING_APPROVAL', 'APPROVED', 'SENT', 'ACKNOWLEDGED', 'PART_RECEIVED'],
    to: 'ON_HOLD',
    needs: 'canCreate',
    label: 'Put on hold',
  },
  resume: { from: ['ON_HOLD'], to: 'DRAFT', needs: 'canCreate', label: 'Taken off hold' },
  close: {
    from: ['SENT', 'ACKNOWLEDGED', 'PART_RECEIVED', 'RECEIVED', 'PENDING_CLOSE'],
    to: 'CLOSED',
    needs: 'canCreate',
    label: 'Closed',
  },
  // Out of PENDING_CLOSE as well as out of CLOSED. `to` here is only the
  // usual landing: the route puts the order where its deliveries say it is
  // (`reopenStatus`), because an order nothing was ever booked in against - a
  // drop-ship, say - is not "everything has turned up" just because it was
  // closed once. An order that went pending
  // because a supplier said they had invoiced it all, and then turns out not to
  // have been, needs a way back to being an ordinary received order - and
  // voiding their invoice is not it: the order would sit pending with nothing
  // pending about it.
  reopen: { from: ['CLOSED', 'PENDING_CLOSE'], to: 'RECEIVED', needs: 'canCreate', label: 'Reopened' },
  cancel: {
    from: ['DRAFT', 'AWAITING_APPROVAL', 'APPROVED', 'SENT', 'ACKNOWLEDGED', 'ON_HOLD'],
    to: 'CANCELLED',
    needs: 'canCreate',
    label: 'Cancelled',
  },
}

/**
 * What the BUTTON says, as opposed to what the history says afterwards.
 *
 * `label` above is past tense because it is written into the audit log once the
 * thing has happened. A button reading "Sent to supplier" on an order that has
 * not been reads as a statement of fact rather than something to press - and
 * `send` in particular needs telling apart from the button that actually emails
 * the order, which this transition does not do.
 */
export const TRANSITION_ACTIONS: Record<PoTransition, string> = {
  submit: 'Submit for approval',
  approve: 'Approve',
  reject: 'Send back to draft',
  send: 'Mark as sent without emailing',
  acknowledge: 'Mark as confirmed by the supplier',
  hold: 'Put on hold',
  resume: 'Take off hold',
  close: 'Close the order',
  reopen: 'Reopen',
  cancel: 'Cancel the order',
}

/**
 * Where a reopened order goes: wherever its deliveries say it is.
 *
 * Everything booked in is Received; some of it, Part received; nothing at all
 * (a drop-shipped order, whose goods go straight to the customer and are never
 * booked in here) goes back to Acknowledged, or Sent if the supplier never
 * confirmed it. Always Received used to tell an order still waiting on sixteen
 * chairs that everything had turned up.
 */
export function reopenStatus(
  lines: ReadonlyArray<{ qty: string; qtyCancelled: string; qtyReceived: string }>,
  acknowledgedAt: string | null,
): PoStatus {
  const live = lines.filter((line) => Number(line.qty) - Number(line.qtyCancelled) > 1e-9)
  if (live.length === 0) return 'RECEIVED'
  const left = (line: (typeof live)[number]) => Number(line.qty) - Number(line.qtyCancelled) - Number(line.qtyReceived)
  if (live.every((line) => left(line) <= 1e-9)) return 'RECEIVED'
  if (live.some((line) => Number(line.qtyReceived) > 1e-9)) return 'PART_RECEIVED'
  return acknowledgedAt ? 'ACKNOWLEDGED' : 'SENT'
}

export type TransitionCheck = { ok: true; to: PoStatus; label: string } | { ok: false; reason: string }

/**
 * Why this order cannot be closed yet, or null.
 *
 * The gate on PENDING_CLOSE, and only on PENDING_CLOSE. That status means a
 * SUPPLIER has said they have invoiced the lot, and the invoices behind it are
 * drafts nobody here has read - closing on their say-so is exactly the thing the
 * status exists to prevent. Every other route to CLOSED is somebody in this
 * building deciding, which is theirs to decide.
 */
export function closeBlockedReason(status: PoStatus, unsettledBills: number): string | null {
  if (status !== 'PENDING_CLOSE') return null
  if (unsettledBills <= 0) return null
  return unsettledBills === 1
    ? 'There is still an invoice on this order nobody has approved. Check it and approve it, or void it, then close the order.'
    : `There are still ${unsettledBills} invoices on this order nobody has approved. Check them and approve them, or void them, then close the order.`
}

export function checkTransition(
  transition: PoTransition,
  from: PoStatus,
  access: PoAccess,
): TransitionCheck {
  const rule = TRANSITIONS[transition]
  if (!rule) return { ok: false, reason: 'That is not something an order can do.' }
  if (!access[rule.needs]) return { ok: false, reason: 'You do not have permission to do that.' }
  if (!rule.from.includes(from)) {
    return { ok: false, reason: `An order that is ${from.toLowerCase().replace(/_/g, ' ')} cannot be ${rule.label.toLowerCase()}.` }
  }
  return { ok: true, to: rule.to, label: rule.label }
}

/** Which transitions this user could run on an order in this state, for the buttons. */
export function availableTransitions(from: PoStatus, access: PoAccess): PoTransition[] {
  return (Object.keys(TRANSITIONS) as PoTransition[]).filter(
    (t) => checkTransition(t, from, access).ok,
  )
}

/**
 * Whether an order in this state may still be edited freely - saved over, with
 * nothing filed and nobody told.
 *
 * A draft is. Anything the supplier already holds is not.
 */
export function isFreelyEditable(status: PoStatus): boolean {
  return status === 'DRAFT' || status === 'AWAITING_APPROVAL'
}

/**
 * Whether an order in this state may be AMENDED - edited with the previous
 * version filed as a revision and the supplier owed a fresh copy.
 *
 * Everything the supplier is holding and has not finished with. A cancelled or
 * closed order is not amended, it is superseded by a new one; and an order that
 * is fully received is history, whatever anybody would now like it to have said.
 */
export function isAmendable(status: PoStatus): boolean {
  return status === 'SENT' || status === 'ACKNOWLEDGED' || status === 'PART_RECEIVED' || status === 'ON_HOLD'
}

/** Which of the two an edit to this order is, or neither. */
export function editMode(status: PoStatus): 'free' | 'amend' | 'refused' {
  if (isFreelyEditable(status)) return 'free'
  return isAmendable(status) ? 'amend' : 'refused'
}

export type SendCheck = { ok: true; amendment: boolean } | { ok: false; reason: string }

/**
 * Whether this order may go to the supplier right now.
 *
 * Stricter than the `send` transition in one place, and deliberately: an order
 * over the approval threshold may not be emailed out of DRAFT. The transition
 * table cannot express that on its own, because whether approval applies at all
 * is a per-order fact rather than a per-state one - and an order raised while
 * approvals were switched off must still be sendable afterwards.
 */
export function canSend(status: PoStatus, approvalRequired: boolean): SendCheck {
  if (approvalRequired && (status === 'DRAFT' || status === 'AWAITING_APPROVAL')) {
    return { ok: false, reason: 'This order is over your approval threshold, so it needs approving before it can go out.' }
  }
  if (status === 'DRAFT' || status === 'APPROVED') return { ok: true, amendment: false }
  if (isAmendable(status)) return { ok: true, amendment: true }
  return {
    ok: false,
    reason: `An order that is ${status.toLowerCase().replace(/_/g, ' ')} cannot be sent to a supplier.`,
  }
}

/**
 * Whether sending this order is also what approves it.
 *
 * An order under the approval threshold never visits AWAITING_APPROVAL, so
 * nobody ever pressed Approve on it - and yet somebody read it and sent it,
 * which is the same decision made with a different button. Without this the
 * order went out with no approver against it and an empty "Authorised by" on
 * the document the supplier was holding.
 *
 * It cannot be used to get round an approval: an order that NEEDS approving is
 * refused by `canSend` while it is still a draft, so the only orders that reach
 * here unapproved are the ones whose sender was always allowed to decide.
 */
export function sendingApproves(status: PoStatus, approvedAt: string | null): boolean {
  return status === 'DRAFT' && !approvedAt
}

/** Whether this total needs somebody with the approve permission before it can go out. */
export function needsApproval(
  total: string | number,
  config: { approvalRequired: boolean; approvalThreshold: number },
): boolean {
  if (!config.approvalRequired) return false
  return Number(total) >= config.approvalThreshold
}

// A charge put on after the order went out - see lib/order-charges.ts. Here,
// with the other "may this order be touched" rules, so the order screen can
// ask without loading anything that talks to the database.
/** The states an order can take a charge in: out with the supplier, or back
 *  from them and not yet put to bed. A draft is edited instead; a closed order
 *  is reopened first, so that closing it again is somebody's decision. */
const CHARGEABLE: ReadonlyArray<PoStatus> = ['SENT', 'ACKNOWLEDGED', 'PART_RECEIVED', 'RECEIVED', 'PENDING_CLOSE', 'ON_HOLD']

/** Why this order cannot take a charge, or null when it can. */
export function chargeRefusal(status: PoStatus): string | null {
  if (CHARGEABLE.includes(status)) return null
  if (status === 'DRAFT' || status === 'AWAITING_APPROVAL' || status === 'APPROVED') {
    return 'This order has not gone out yet - edit it and add the line instead.'
  }
  if (status === 'CLOSED') return 'This order is closed. Reopen it first, then add the charge.'
  return `An order that is ${status.toLowerCase().replace(/_/g, ' ')} cannot take a charge.`
}
