import { useState } from 'react'
import { toast } from 'sonner'
import api from '@/lib/scheduleApi'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

// The owner's name and email: first-time setup and the Settings panel use this form.
export default function OwnerDetailsForm({ initialName = '', initialEmail = '', saveLabel = 'Save', onSaved, idPrefix = 'owner' }) {
  const [name, setName] = useState(initialName)
  const [email, setEmail] = useState(initialEmail)
  const [saving, setSaving] = useState(false)

  const save = async (e) => {
    e.preventDefault()
    if (!name.trim()) return toast.error('Enter your name')
    setSaving(true)
    try {
      const data = await api.updateOwner({ name: name.trim(), email: email.trim() })
      toast.success('Your details are saved')
      onSaved?.(data)
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Could not save your details')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-name`}>Your name</Label>
        <Input id={`${idPrefix}-name`} value={name} onChange={(e) => setName(e.target.value)} className="rounded-none" autoComplete="name" />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-email`}>Your email</Label>
        <Input id={`${idPrefix}-email`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="rounded-none" autoComplete="email" />
        <p className="text-xs text-zinc-500 font-body">Notifications go here when a listing has no other email.</p>
      </div>
      <Button type="submit" disabled={saving} className="rounded-none text-xs uppercase tracking-widest bg-zinc-950 text-white hover:bg-zinc-800">
        {saving ? 'Saving…' : saveLabel}
      </Button>
    </form>
  )
}
