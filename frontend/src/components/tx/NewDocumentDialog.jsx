import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import StarterCheckbox from '@/components/tx/StarterCheckbox'

// Name a new document for an emailed file, and optionally add it to the starter list.
export default function NewDocumentDialog({ open, onOpenChange, defaultName = '', dealType = 'listing', onSubmit }) {
  const [name, setName] = useState('')
  const [addToStarter, setAddToStarter] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setName(defaultName)
    setAddToStarter(false)
  }, [open, defaultName])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-none border-zinc-300 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-light">New document</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!name.trim()) return
            setSaving(true)
            try {
              await onSubmit({ name: name.trim(), addToStarter })
            } finally {
              setSaving(false)
            }
          }}
        >
          <div>
            <Label htmlFor="newdoc-name">Document name</Label>
            <Input id="newdoc-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} className="mt-1 rounded-none" required />
          </div>
          <StarterCheckbox checked={addToStarter} onChange={setAddToStarter} dealType={dealType} />
          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-none" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" className="rounded-none" disabled={saving}>
              {saving ? 'Saving…' : 'File'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
