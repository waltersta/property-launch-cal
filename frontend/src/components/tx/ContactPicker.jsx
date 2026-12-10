import { contactLabel } from '@/lib/txApi'

// A select that fills other fields from the saved contact list.
export default function ContactPicker({ contacts, onPick, label = 'Fill from contacts' }) {
  if (!contacts?.length) return null
  const sorted = [...contacts].sort((a, b) => contactLabel(a).localeCompare(contactLabel(b)))
  return (
    <select
      aria-label={label}
      value=""
      onChange={(e) => {
        const c = sorted.find((x) => x.id === e.target.value)
        if (c) onPick(c)
      }}
      className="h-8 border border-zinc-300 bg-white px-2 text-xs font-body text-zinc-600 max-w-full"
    >
      <option value="" disabled hidden>{label}</option>
      {sorted.map((c) => (
        <option key={c.id} value={c.id}>
          {contactLabel(c)}
          {c.role ? ` (${c.role})` : ''}
        </option>
      ))}
    </select>
  )
}
