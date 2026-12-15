// Choices for invoice documents. Free text is allowed too.
export const PAYERS = ['Seller', 'Buyer', 'Listing agent', 'Buyer’s agent', 'Split']
export const PAYMENT_METHODS = ['Check', 'Credit card', 'Bank transfer', 'Zelle', 'Through escrow', 'Cash']

export function invoiceSummary(d) {
  if (!d?.is_invoice) return ''
  const parts = [d.paid ? 'Paid' : 'Unpaid']
  if (d.payer) parts.push(`${d.payer} pays`)
  return parts.join(' · ')
}
