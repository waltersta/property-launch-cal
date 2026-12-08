import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import ContactPicker from '@/components/tx/ContactPicker'

export default function RequestDialog({ open, onOpenChange, doc, propertyName, agentName, contacts, onSend }) {
  const [form, setForm] = useState({ to: '', cc: '', subject: '', body: '' })
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (!open || !doc) return
    const supplier = contacts?.find((c) => c.email && c.email === doc.supplier_email)
    const hello = supplier?.name ? supplier.name.split(' ')[0] : ''
    setForm({
      to: doc.supplier_email || '',
      cc: '',
      subject: `${doc.name}: ${propertyName}`,
      body: `${hello ? `Hello ${hello},` : 'Hello,'}\n\nPlease send the ${doc.name.replace(/\s*\(.*\)$/, '')} for ${propertyName}.\n\nThank you,\n${agentName || ''}`.trim(),
    })
  }, [open, doc, propertyName, agentName, contacts])

  const update = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-none border-zinc-300 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-light">Request {doc?.name}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault()
            setSending(true)
            try {
              await onSend(form)
            } finally {
              setSending(false)
            }
          }}
        >
          <div>
            <div className="flex items-end justify-between gap-2">
              <Label htmlFor="rq-to">To</Label>
              <ContactPicker contacts={contacts?.filter((c) => c.email)} label="Choose contact" onPick={(c) => update('to', c.email)} />
            </div>
            <Input id="rq-to" required value={form.to} onChange={(e) => update('to', e.target.value)} className="mt-1 rounded-none" placeholder="name@example.com" />
          </div>
          <div>
            <Label htmlFor="rq-cc">Cc</Label>
            <Input id="rq-cc" value={form.cc} onChange={(e) => update('cc', e.target.value)} className="mt-1 rounded-none" placeholder="Separate addresses with commas" />
          </div>
          <div>
            <Label htmlFor="rq-subject">Subject</Label>
            <Input id="rq-subject" value={form.subject} onChange={(e) => update('subject', e.target.value)} className="mt-1 rounded-none" />
          </div>
          <div>
            <Label htmlFor="rq-body">Message</Label>
            <textarea id="rq-body" rows={7} value={form.body} onChange={(e) => update('body', e.target.value)} className="mt-1 w-full border border-zinc-300 px-3 py-2 text-sm" />
          </div>
          <p className="text-xs text-zinc-500 font-body">
            The app sends this. You get a blind copy, and replies go to your email address. The document is marked Requested with today’s date.
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-none" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" className="rounded-none" disabled={sending}>{sending ? 'Sending…' : 'Send request'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
