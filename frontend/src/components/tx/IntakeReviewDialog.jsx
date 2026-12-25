import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { toast } from 'sonner'
import tx, { errorText } from '@/lib/txApi'
import ContractReviewDialog from '@/components/tx/ContractReviewDialog'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'

const TYPE_LABEL = { listing_agreement: 'listing agreement', purchase_agreement: 'purchase agreement' }
const field = 'rounded-none h-9 text-sm'

function clientNames(extract, dealType) {
  const role = dealType === 'purchase' ? /buyer/i : /seller/i
  return (extract?.parties || [])
    .filter((p) => role.test(p.role || '') && !/agent|broker/i.test(p.role || '') && p.name)
    .map((p) => p.name)
    .slice(0, 4)
    .join(', ')
}

// Check what Claude read from an emailed agreement, then make the transaction (or add it to a listing).
export default function IntakeReviewDialog({ open, onOpenChange, intake, listings = [], onCreated }) {
  const extract = intake?.extract
  const [target, setTarget] = useState('')
  const [name, setName] = useState('')
  const [dealType, setDealType] = useState('listing')
  const [clients, setClients] = useState('')

  useEffect(() => {
    if (!open || !intake) return
    const dt = intake.document_type === 'purchase_agreement' ? 'purchase' : 'listing'
    setTarget(intake.match?.slug || '')
    setName(intake.suggested_name || '')
    setDealType(dt)
    setClients(clientNames(intake.extract, dt))
  }, [open, intake])

  if (!intake || !extract) return null
  const isPurchase = intake.document_type === 'purchase_agreement'
  const targetName = listings.find((l) => l.slug === target)?.name || intake.match?.name || ''

  const apply = async (body) => {
    if (!target && !name.trim()) {
      toast.error('Enter a name for the transaction')
      return
    }
    try {
      const res = await tx.createFromIntake(intake.id, {
        ...body,
        target,
        property_name: name.trim(),
        deal_type: dealType,
        clients: clients.split(',').map((s) => s.trim()).filter(Boolean),
      })
      toast.success(res.created ? `Created “${res.property_name}”` : `Added to “${res.property_name}”`)
      onCreated?.(res)
    } catch (err) {
      toast.error(errorText(err, 'Could not save'))
    }
  }

  const intro = (
    <div className="text-sm font-body text-zinc-600 space-y-1">
      <p>
        Claude read “{intake.file_name}” as a {TYPE_LABEL[intake.document_type] || 'document that is not a listing or purchase agreement'}
        {extract.form_name ? ` (${extract.form_name})` : ''}
        {extract.property_address ? ` for ${extract.property_address}` : ''}.{' '}
        <button type="button" className="text-sky-700 hover:underline" onClick={() => tx.openIntakeFile(intake.id)}>
          Open the PDF
        </button>
      </p>
      <p>Check every line against the document. Only ticked lines are saved. Nothing is made until you press the button at the bottom.</p>
    </div>
  )

  return (
    <ContractReviewDialog
      open={open}
      onOpenChange={onOpenChange}
      extract={extract}
      onApply={apply}
      title={target ? 'Add to a listing' : 'Start a transaction'}
      intro={intro}
      applyLabel={target ? `Add to ${targetName}` : 'Create transaction'}
      showContractFields={isPurchase}
    >
      {intake.document_type === 'other' && (
        <p className="flex gap-2 border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-body text-amber-900">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          Claude does not think this is a listing agreement or a purchase agreement.
        </p>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm font-body" data-testid="intake-target">
        <label className="space-y-1">
          <span className="block">Add to</span>
          <select className="h-9 w-full border border-zinc-300 bg-white px-2 text-sm" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">A new transaction</option>
            {listings.map((l) => (
              <option key={l.slug} value={l.slug}>
                {l.name}
                {intake.match?.slug === l.slug ? ' (same address)' : ''}
              </option>
            ))}
          </select>
          {intake.match && (
            <span className="block text-xs text-zinc-500">The address matches “{intake.match.name}”.</span>
          )}
        </label>
        {!target && (
          <label className="space-y-1">
            <span className="block">Name</span>
            <Input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. 125 Ocean View Ave" />
          </label>
        )}
        {!target && (
          <label className="space-y-1">
            <span className="block">Type</span>
            <select
              className="h-9 w-full border border-zinc-300 bg-white px-2 text-sm"
              value={dealType}
              onChange={(e) => {
                setDealType(e.target.value)
                setClients(clientNames(extract, e.target.value))
              }}
            >
              <option value="listing">Listing (seller side)</option>
              <option value="purchase">Purchase (buyer side)</option>
            </select>
          </label>
        )}
        {!target && (
          <label className="space-y-1">
            <span className="block">Clients</span>
            <Input className={field} value={clients} onChange={(e) => setClients(e.target.value)} placeholder="Names, separated by commas" />
          </label>
        )}
      </div>
      {isPurchase && target && (
        <div className="flex flex-wrap items-center gap-3 border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm font-body" data-testid="intake-offer">
          <span className="flex-1 min-w-[220px]">Is this an offer on {targetName}? Add it to that listing’s Offers to compare it with the others. Nothing else changes.</span>
          <Button type="button" variant="outline" size="sm" className="rounded-none text-xs" onClick={async () => {
            try {
              const res = await tx.intakeToOffer(intake.id, target)
              toast.success(`Added to the offers on “${res.property_name}”. Claude is reading it.`)
              onCreated?.({ ...res, created: false })
            } catch (err) {
              toast.error(errorText(err, 'Could not add as an offer'))
            }
          }}>
            Add as an offer
          </Button>
        </div>
      )}
      {intake.document_type === 'listing_agreement' && (
        <p className="text-sm font-body text-zinc-600">
          {extract.list_price ? `List price ${extract.list_price}. ` : ''}
          {extract.listing_start_date || extract.listing_end_date
            ? `Listing period ${extract.listing_start_date || '?'} to ${extract.listing_end_date || '?'}.`
            : ''}
        </p>
      )}
    </ContractReviewDialog>
  )
}
