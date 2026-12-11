// Order of the listing menu. The choice is saved in this browser.
export const DEAL_SORTS = [
  { value: 'touched', label: 'Most recently touched' },
  { value: 'deadline', label: 'Earliest deadline' },
  { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' },
  { value: 'name', label: 'Name (A to Z)' },
]

const KEY = 'deal_menu_sort'

export function savedDealSort() {
  const v = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null
  return DEAL_SORTS.some((s) => s.value === v) ? v : 'touched'
}

export function saveDealSort(value) {
  try {
    localStorage.setItem(KEY, value)
  } catch {
    /* private mode */
  }
}

const byName = (a, b) => (a.property_name || '').localeCompare(b.property_name || '')

export function sortDeals(rows, sort) {
  const list = [...(rows || [])]
  switch (sort) {
    case 'deadline':
      // Listings with no open deadline go last.
      return list.sort((a, b) =>
        (a.next_deadline_on || '9999').localeCompare(b.next_deadline_on || '9999') || byName(a, b))
    case 'oldest':
      return list.sort((a, b) => a.id - b.id)
    case 'newest':
      return list.sort((a, b) => b.id - a.id)
    case 'name':
      return list.sort(byName)
    default:
      return list.sort((a, b) => (b.last_touched || '').localeCompare(a.last_touched || '') || b.id - a.id)
  }
}

function shortDate(iso) {
  if (!iso) return ''
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

// Small note at the right of each menu row, for the sorts that use a date.
export function dealSortNote(row, sort) {
  if (sort === 'deadline') return row.next_deadline_on ? `Due ${shortDate(row.next_deadline_on)}` : 'No deadline'
  if (sort === 'touched') return shortDate(row.last_touched)
  return ''
}
