// Checkbox: also add this document to the starter list for new deals.
export default function StarterCheckbox({ checked, onChange, dealType = 'listing' }) {
  return (
    <label className="flex items-start gap-2 text-sm font-body">
      <input type="checkbox" className="mt-0.5" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        Also add to the {dealType === 'purchase' ? 'purchase' : 'listing'} starter list
        <span className="block text-xs text-zinc-500">New {dealType === 'purchase' ? 'purchases' : 'listings'} get this document automatically.</span>
      </span>
    </label>
  )
}
