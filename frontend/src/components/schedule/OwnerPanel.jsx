import { useEffect, useState } from 'react'
import api from '@/lib/scheduleApi'
import OwnerDetailsForm from '@/components/schedule/OwnerDetailsForm'

// Settings: the owner's name and email.
export default function OwnerPanel({ onSaved }) {
  const [owner, setOwner] = useState(null)

  useEffect(() => {
    api.getOwner().then(setOwner).catch(() => setOwner({ name: '', email: '' }))
  }, [])

  return (
    <div className="schedule-panel-card p-4 space-y-3" data-testid="owner-panel">
      <p className="text-xs uppercase tracking-widest text-zinc-500 font-medium">Your details</p>
      <p className="text-sm text-zinc-600 font-body leading-snug">
        Used in the built-in banner and as the agent on listings that have no agent name.
      </p>
      {owner && (
        <OwnerDetailsForm initialName={owner.name} initialEmail={owner.email} onSaved={(d) => { setOwner(d); onSaved?.() }} />
      )}
    </div>
  )
}
