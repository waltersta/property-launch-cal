import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

const cell = 'rounded-none h-8 text-sm'

export default function ContractReviewDialog({
  open,
  onOpenChange,
  extract,
  onApply,
  title = 'Check the contract dates',
  intro = null,
  applyLabel = 'Apply ticked lines',
  showContractFields = true,
  children = null,
}) {
  const [top, setTop] = useState({})
  const [deadlines, setDeadlines] = useState([])
  const [parties, setParties] = useState([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open || !extract) return
    setTop({
      acceptance_date: extract.acceptance_date || '',
      use_acceptance: Boolean(extract.acceptance_date),
      purchase_price: extract.purchase_price || '',
      use_price: Boolean(extract.purchase_price),
      initial_deposit: extract.initial_deposit || '',
      use_deposit: Boolean(extract.initial_deposit),
    })
    setDeadlines(
      (extract.deadlines || []).map((d) => ({
        use: true,
        name: d.name,
        days: d.days_after_acceptance ?? '',
        date: d.date || '',
        is_form_default: d.is_form_default,
        source_text: d.source_text,
      })),
    )
    setParties((extract.parties || []).map((x) => ({ use: true, ...x })))
  }, [open, extract])

  const setRow = (setter) => (i, patch) => setter((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const setDl = setRow(setDeadlines)
  const setParty = setRow(setParties)

  const apply = async () => {
    setSaving(true)
    try {
      await onApply({
        acceptance_date: showContractFields && top.use_acceptance ? top.acceptance_date || null : null,
        purchase_price: showContractFields && top.use_price ? top.purchase_price || null : null,
        initial_deposit: showContractFields && top.use_deposit ? top.initial_deposit || null : null,
        deadlines: deadlines
          .filter((d) => d.use && d.name.trim())
          .map((d) => ({
            name: d.name.trim(),
            days: d.days === '' || d.days === null ? null : Number(d.days),
            date: d.days === '' || d.days === null ? d.date || null : null,
          })),
        parties: parties
          .filter((x) => x.use)
          .map(({ role, name, company, phone, email }) => ({ role, name, company, phone, email })),
      })
    } finally {
      setSaving(false)
    }
  }

  if (!extract) return null
  const warnings = extract.warnings || []

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-none border-zinc-300 sm:max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-light">{title}</DialogTitle>
        </DialogHeader>
        {intro || (
          <p className="text-sm font-body text-zinc-600">
            Claude read {extract.form_name || 'the contract'}
            {extract.property_address ? ` for ${extract.property_address}` : ''}. Check every line against the contract.
            Only ticked lines are saved.
          </p>
        )}

        {warnings.length > 0 && (
          <div className="border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-body text-amber-900 space-y-1">
            {warnings.map((w, i) => (
              <p key={i} className="flex gap-2">
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                {w}
              </p>
            ))}
          </div>
        )}

        {children}

        {showContractFields && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm font-body">
          <label className="space-y-1">
            <span className="flex items-center gap-2">
              <input type="checkbox" checked={!!top.use_acceptance} onChange={(e) => setTop({ ...top, use_acceptance: e.target.checked })} />
              Acceptance date
            </span>
            <Input type="date" className={cell} value={top.acceptance_date || ''} onChange={(e) => setTop({ ...top, acceptance_date: e.target.value, use_acceptance: true })} />
            <span className="block text-xs text-zinc-500">{extract.acceptance_source}</span>
          </label>
          <label className="space-y-1">
            <span className="flex items-center gap-2">
              <input type="checkbox" checked={!!top.use_price} onChange={(e) => setTop({ ...top, use_price: e.target.checked })} />
              Purchase price
            </span>
            <Input className={cell} value={top.purchase_price || ''} onChange={(e) => setTop({ ...top, purchase_price: e.target.value })} />
          </label>
          <label className="space-y-1">
            <span className="flex items-center gap-2">
              <input type="checkbox" checked={!!top.use_deposit} onChange={(e) => setTop({ ...top, use_deposit: e.target.checked })} />
              Initial deposit
            </span>
            <Input className={cell} value={top.initial_deposit || ''} onChange={(e) => setTop({ ...top, initial_deposit: e.target.value })} />
          </label>
        </div>
        )}

        <div>
          <p className="overline text-zinc-500 mb-2">Deadlines</p>
          <p className="text-xs text-zinc-500 font-body mb-2">
            Enter days after acceptance, or clear the days and enter a fixed date. A deadline with the same name as one
            already on the listing is updated, not added twice.
          </p>
          <div className="overflow-x-auto border border-zinc-200">
            <table className="w-full text-sm font-body">
              <thead>
                <tr className="bg-zinc-50 text-left text-xs uppercase tracking-widest text-zinc-500">
                  <th className="px-2 py-2 w-8" />
                  <th className="px-2 py-2">Deadline</th>
                  <th className="px-2 py-2 w-24">Days</th>
                  <th className="px-2 py-2 w-40">Or date</th>
                  <th className="px-2 py-2">From the contract</th>
                </tr>
              </thead>
              <tbody>
                {deadlines.length === 0 && (
                  <tr><td colSpan={5} className="px-2 py-4 text-center text-zinc-500">No deadlines found.</td></tr>
                )}
                {deadlines.map((d, i) => (
                  <tr key={i} className="border-t border-zinc-100 align-top">
                    <td className="px-2 py-2"><input type="checkbox" checked={d.use} onChange={(e) => setDl(i, { use: e.target.checked })} /></td>
                    <td className="px-2 py-2"><Input className={cell} value={d.name} onChange={(e) => setDl(i, { name: e.target.value })} /></td>
                    <td className="px-2 py-2"><Input className={cell} type="number" min="0" value={d.days} onChange={(e) => setDl(i, { days: e.target.value })} /></td>
                    <td className="px-2 py-2"><Input className={cell} type="date" value={d.date} disabled={d.days !== ''} onChange={(e) => setDl(i, { date: e.target.value })} /></td>
                    <td className="px-2 py-2 text-xs text-zinc-600">
                      {d.is_form_default && <span className="inline-block mr-1 border border-amber-300 bg-amber-50 px-1 text-amber-800">form default</span>}
                      {d.source_text}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <p className="overline text-zinc-500 mb-2">People and companies</p>
          <div className="overflow-x-auto border border-zinc-200">
            <table className="w-full text-sm font-body">
              <thead>
                <tr className="bg-zinc-50 text-left text-xs uppercase tracking-widest text-zinc-500">
                  <th className="px-2 py-2 w-8" />
                  <th className="px-2 py-2">Role</th>
                  <th className="px-2 py-2">Name</th>
                  <th className="px-2 py-2">Company</th>
                  <th className="px-2 py-2">Phone</th>
                  <th className="px-2 py-2">Email</th>
                </tr>
              </thead>
              <tbody>
                {parties.length === 0 && (
                  <tr><td colSpan={6} className="px-2 py-4 text-center text-zinc-500">No people found.</td></tr>
                )}
                {parties.map((x, i) => (
                  <tr key={i} className="border-t border-zinc-100">
                    <td className="px-2 py-2"><input type="checkbox" checked={x.use} onChange={(e) => setParty(i, { use: e.target.checked })} /></td>
                    {['role', 'name', 'company', 'phone', 'email'].map((k) => (
                      <td key={k} className="px-2 py-2">
                        <Input className={cell} value={x[k] || ''} onChange={(e) => setParty(i, { [k]: e.target.value })} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <DialogFooter sticky>
          <Button type="button" variant="outline" className="rounded-none" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" className="rounded-none" disabled={saving} onClick={apply}>
            {saving ? 'Saving…' : applyLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
