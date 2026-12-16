import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react'

// A table column header that sorts the table when clicked (see useTableSort).
export default function SortHeader({ label, column, sort, onSort, className = '' }) {
  const active = sort?.key === column
  const dir = active ? sort.dir : null
  const Icon = dir === 'asc' ? ArrowUp : dir === 'desc' ? ArrowDown : ChevronsUpDown
  const next = !active ? 'A to Z' : dir === 'asc' ? 'Z to A' : 'the original order'
  return (
    <th
      className={`px-4 py-3 font-medium ${className}`}
      aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        title={`Sort by ${label.toLowerCase()}: ${next}`}
        className={`group inline-flex items-center gap-1 text-left uppercase tracking-widest hover:text-zinc-900 ${active ? 'text-zinc-900' : ''}`}
        data-testid={`sort-${column}`}
      >
        {label}
        <Icon className={`h-3 w-3 shrink-0 ${active ? '' : 'opacity-0 group-hover:opacity-60 group-focus-visible:opacity-60'}`} />
      </button>
    </th>
  )
}
