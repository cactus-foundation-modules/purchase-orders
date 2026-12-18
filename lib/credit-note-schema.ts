import { z } from 'zod'

// What a person says a supplier's credit note gives money back for, as it
// arrives from a screen: line by line (a line of the order, or something not on
// it), and whether it is the credit a return on the order was waiting for.
// Shared by the two doors a credit note comes in by - the Paperwork list, and
// the order's own Credit notes card - so neither takes a shape the other would
// refuse. The order's own description and VAT rate win over whatever is sent
// for one of its lines (lib/credit-note-filing.ts).

export const CreditMoney = z.string().trim().regex(/^\d{1,10}(\.\d{1,2})?$/, 'That amount does not look right.')
export const CreditRate = z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, 'That VAT rate does not look right.')

export const CreditChoiceBody = z.object({
  lines: z
    .array(
      z.object({
        orderLineId: z.string().min(1).max(100).nullable(),
        description: z.string().trim().min(1, 'Say what each thing on the credit note is for.').max(200),
        qty: z.string().regex(/^\d+(\.\d{1,3})?$/).nullable(),
        net: CreditMoney,
        taxRatePercent: CreditRate,
      }),
    )
    .min(1, 'Tick what their credit note gives money back for.')
    .max(500),
  returnId: z.string().min(1).max(100).nullable(),
  reason: z.string().max(500).nullable().optional(),
})
