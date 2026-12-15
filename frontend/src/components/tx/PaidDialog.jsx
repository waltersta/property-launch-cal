import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PAYMENT_METHODS } from '@/lib/invoice'

function todayIso() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

// Mark an invoice paid: when and how.
export default function PaidDialog({ doc, onOpenChange, onSubmit }) {
  const [paidOn, setPaidOn] = useState('')
  const [method, setMethod] = useState('')

  useEffect(() => {
    if (!doc) return
    setPaidOn(doc.paid_on || todayIso())
    setMethod(doc.paid_method || '')
  }, [doc])

  return (
    <Dialog open={Boolean(doc)} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-none border-zinc-300 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-light">Mark “{doc?.name}” paid</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            onSubmit({ paid: true, paid_on: paidOn || todayIso(), paid_method: method.trim() })
          }}
        >
          <div>
            <Label htmlFor="paid-on">Date paid</Label>
            <Input id="paid-on" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className="mt-1 rounded-none" />
          </div>
          <div>
            <Label htmlFor="paid-method">How paid</Label>
            <Input id="paid-method" list="paid-method-options" value={method} onChange={(e) => setMethod(e.target.value)}
              className="mt-1 rounded-none" placeholder="e.g. Check, Credit card, Through escrow" />
            <datalist id="paid-method-options">
              {PAYMENT_METHODS.map((m) => <option key={m} value={m} />)}
            </datalist>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-none" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" className="rounded-none">Mark paid</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
