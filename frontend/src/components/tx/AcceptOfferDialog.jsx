import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { todayIso } from '@/lib/txApi'

// Accept an offer: choose the acceptance date and, if there were counter offers, the final signed contract.
export default function AcceptOfferDialog({ open, onOpenChange, offer, onSubmit }) {
  const [date, setDate] = useState('')
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef(null)

  useEffect(() => {
    if (!open) return
    setDate(todayIso())
    setFile(null)
    setBusy(false)
  }, [open])

  if (!offer) return null

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      await onSubmit({ acceptance_date: date, contract: file })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="rounded-none border-zinc-300 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-light">Accept the offer from {offer.terms.buyers || offer.file_name}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4 text-sm font-body">
          <p className="text-zinc-600">
            The app marks this offer accepted and puts the contract in Documents. Claude then reads the contract for
            Deadlines and Contacts. You check each line before it is saved.
          </p>
          <label className="block space-y-1">
            <span className="block text-xs uppercase tracking-widest text-zinc-500">Acceptance date</span>
            <Input type="date" required className="rounded-none h-9 w-48" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <div className="space-y-1">
            <span className="block text-xs uppercase tracking-widest text-zinc-500">Final signed contract (optional)</span>
            <p className="text-zinc-600">
              If there were counter offers, upload the signed contract with all counters. If not, Claude reads the offer PDF.
            </p>
            <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => setFile(e.target.files?.[0] || null)} />
            <div className="flex items-center gap-3">
              <Button type="button" variant="outline" size="sm" className="rounded-none text-xs" onClick={() => fileRef.current?.click()}>
                Choose PDF
              </Button>
              <span className="text-zinc-700">{file ? file.name : `Use “${offer.file_name}”`}</span>
              {file && (
                <button type="button" className="text-xs text-sky-700 hover:underline" onClick={() => { setFile(null); if (fileRef.current) fileRef.current.value = '' }}>
                  Clear
                </button>
              )}
            </div>
          </div>
          {busy && <p className="text-zinc-500">Claude is reading the contract. This can take a minute or two.</p>}
          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-none" disabled={busy} onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" className="rounded-none" disabled={busy || !date}>{busy ? 'Reading…' : 'Accept and read'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
