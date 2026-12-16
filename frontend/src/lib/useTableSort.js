import { useMemo, useState } from 'react'

// Spreadsheet-style sorting for a table.
// Click a column header: A to Z. Click again: Z to A. Click a third time: the table's own order.
// Empty values always go last. The choice is saved in this browser for each table.

function read(key) {
  try {
    const v = JSON.parse(localStorage.getItem(`table_sort:${key}`) || 'null')
    return v && v.key && (v.dir === 'asc' || v.dir === 'desc') ? v : null
  } catch {
    return null
  }
}

function isEmpty(v) {
  return v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v))
}

function compare(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'boolean' || typeof b === 'boolean') return Number(Boolean(a)) - Number(Boolean(b))
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
}

/**
 * rows: the rows in the table's own order.
 * accessors: { columnKey: (row) => value }. A value can be a string, number, boolean or null.
 * storageKey: a name for this table, to remember the choice.
 */
export function useTableSort(rows, accessors, storageKey) {
  const [sort, setSortState] = useState(() => (storageKey ? read(storageKey) : null))

  const setSort = (next) => {
    setSortState(next)
    if (!storageKey) return
    try {
      if (next) localStorage.setItem(`table_sort:${storageKey}`, JSON.stringify(next))
      else localStorage.removeItem(`table_sort:${storageKey}`)
    } catch {
      /* storage full or blocked: sorting still works for this visit */
    }
  }

  const toggle = (key) => {
    if (!sort || sort.key !== key) setSort({ key, dir: 'asc' })
    else if (sort.dir === 'asc') setSort({ key, dir: 'desc' })
    else setSort(null)
  }

  const get = sort ? accessors[sort.key] : null
  const sorted = useMemo(() => {
    if (!get) return rows
    const sign = sort.dir === 'desc' ? -1 : 1
    return [...rows].sort((x, y) => {
      const a = get(x)
      const b = get(y)
      const ea = isEmpty(a)
      const eb = isEmpty(b)
      if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1
      return sign * compare(a, b)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort?.key, sort?.dir, get])

  return { sorted, sort: get ? sort : null, toggle }
}
