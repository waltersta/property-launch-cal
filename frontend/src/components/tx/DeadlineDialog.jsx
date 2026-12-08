import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const empty = { name: '', basis: 'days', days: '', fixed_date: '', client_visible: true, notes: '' }

export default function DeadlineDialog({ open, onOpenChange, initial, onSubmit }) {
  const [form, setForm] = useState(empty)

  useEffect(() => {
    if (!open) return
    setForm(
      initial
        ? {
            name: initial.name,
            basis: initial.basis || 'days',
            days: initial.days ?? '',
            fixed_date: initial.fixed_date || '',
            client_visible: initial.client_visible !== false,
            notes: initial.notes || '',
          }
        : empty,
    )
  }, [open, initial])

  const update = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  const submit = (e) => {
    e.preventDefault()
    if (!form.name.trim()) return
    onSubmit({
      name: form.name.trim(),
      basis: form.basis,
      days: form.basis === 'days' && form.days !== '' ? Number(form.days) : null,
      fixed_date: form.basis === 'date' ? form.fixed_date || null : null,
      client_visible: form.client_visible,
      notes: form.notes.trim(),
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-none border-zinc-300 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-light">{initial ? 'Edit deadline' : 'Add deadline'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div>
            <Label htmlFor="dl-name">Deadline</Label>
            <Input id="dl-name" required value={form.name} onChange={(e) => update('name', e.target.value)} className="mt-1 rounded-none" />
          </div>
          <div className="space-y-2 text-sm font-body">
            <label className="flex items-center gap-2">
              <input type="radio" name="dl-basis" checked={form.basis === 'days'} onChange={() => update('basis', 'days')} />
              Days after acceptance
              <Input
                type="number"
                min="0"
                aria-label="Days after acceptance"
                value={form.days}
                disabled={form.basis !== 'days'}
                onChange={(e) => update('days', e.target.value)}
                className="rounded-none h-8 w-24"
              />
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="dl-basis" checked={form.basis === 'date'} onChange={() => update('basis', 'date')} />
              Fixed date
              <Input
                type="date"
                aria-label="Fixed date"
                value={form.fixed_date}
                disabled={form.basis !== 'date'}
                onChange={(e) => update('fixed_date', e.target.value)}
                className="rounded-none h-8 w-44"
              />
            </label>
          </div>
          <div>
            <Label htmlFor="dl-notes">Notes</Label>
            <textarea id="dl-notes" rows={2} value={form.notes} onChange={(e) => update('notes', e.target.value)} className="mt-1 w-full border border-zinc-300 px-3 py-2 text-sm" />
          </div>
          <label className="flex items-center gap-2 text-sm font-body">
            <input type="checkbox" checked={form.client_visible} onChange={(e) => update('client_visible', e.target.checked)} />
            Client can see this deadline
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-none" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" className="rounded-none">Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
