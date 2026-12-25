import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import tx from '@/lib/txApi'

// Check and correct the terms Claude read from one offer.
export default function OfferDialog({ open, onOpenChange, offer, fields, onSubmit }) {
  const [terms, setTerms] = useState({})
  const [notes, setNotes] = useState('')
  const [received, setReceived] = useState('')

  useEffect(() => {
    if (!open || !offer) return
    setTerms({ ...offer.terms })
    setNotes(offer.notes || '')
    setReceived(offer.received_on || '')
  }, [open, offer])

  if (!offer) return null

  const submit = (e) => {
    e.preventDefault()
    onSubmit({ terms, notes, received_on: received })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-none border-zinc-300 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-light">Offer from {offer.terms.buyers || offer.file_name}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <p className="text-sm font-body text-zinc-600">
            Claude read these terms from “{offer.file_name}”. Check each one against the PDF.{' '}
            <button type="button" className="text-sky-700 hover:underline" onClick={() => tx.openOfferFile(offer.id)}>
              Open the PDF
            </button>
          </p>
          {offer.warnings?.length > 0 && (
            <div className="flex gap-2 border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-body text-amber-900">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <ul className="space-y-1">
                {offer.warnings.map((w, i) => <li key={i}>{w}</li>)}
              </ul>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm font-body">
            {fields.map((f) =>
              f.key === 'other_terms' ? (
                <label key={f.key} className="space-y-1 sm:col-span-2">
                  <span className="block text-xs uppercase tracking-widest text-zinc-500">{f.label}</span>
                  <textarea rows={2} value={terms[f.key] || ''} onChange={(e) => setTerms({ ...terms, [f.key]: e.target.value })}
                    className="w-full border border-zinc-300 px-3 py-2 text-sm" />
                </label>
              ) : (
                <label key={f.key} className="space-y-1">
                  <span className="block text-xs uppercase tracking-widest text-zinc-500">{f.label}</span>
                  <Input className="rounded-none h-9" value={terms[f.key] || ''} onChange={(e) => setTerms({ ...terms, [f.key]: e.target.value })} />
                </label>
              ),
            )}
            <label className="space-y-1">
              <span className="block text-xs uppercase tracking-widest text-zinc-500">Received</span>
              <Input type="date" className="rounded-none h-9" value={received} onChange={(e) => setReceived(e.target.value)} />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="block text-xs uppercase tracking-widest text-zinc-500">Your notes</span>
              <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full border border-zinc-300 px-3 py-2 text-sm" />
            </label>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-none" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" className="rounded-none">Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
