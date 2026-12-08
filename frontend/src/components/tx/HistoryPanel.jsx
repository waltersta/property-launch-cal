import { useEffect, useState } from 'react'
import { History } from 'lucide-react'
import tx from '@/lib/txApi'
import { Button } from '@/components/ui/button'

function when(iso) {
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

// Change history for one listing (admin only).
export default function HistoryPanel({ slug, refreshKey }) {
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState(null)
  const [all, setAll] = useState(false)

  useEffect(() => {
    if (!open || !slug) return
    tx.listActivity(slug).then(setRows).catch(() => setRows([]))
  }, [open, slug, refreshKey])

  const shown = rows ? (all ? rows : rows.slice(0, 25)) : []

  return (
    <div className="mt-6 border border-zinc-200 bg-white" data-testid="history-panel">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2 px-4 py-3 text-left text-sm font-body text-zinc-800 hover:bg-zinc-50"
      >
        <History className="h-4 w-4 text-zinc-500" />
        <span className="font-medium">Change history</span>
        <span className="text-zinc-500">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <div className="border-t border-zinc-200">
          {rows === null ? (
            <p className="px-4 py-3 text-sm text-zinc-500">Loading…</p>
          ) : rows.length === 0 ? (
            <p className="px-4 py-3 text-sm text-zinc-500">No changes recorded yet.</p>
          ) : (
            <table className="w-full text-sm font-body">
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} className="border-t border-zinc-100 first:border-t-0 align-top">
                    <td className="px-4 py-2 whitespace-nowrap text-zinc-500">{when(r.at)}</td>
                    <td className="px-4 py-2 whitespace-nowrap text-zinc-700">{r.actor || '—'}</td>
                    <td className="px-4 py-2 whitespace-nowrap text-xs uppercase tracking-widest text-zinc-400">{r.area}</td>
                    <td className="px-4 py-2 text-zinc-900">{r.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {rows && rows.length > 25 && (
            <div className="px-4 py-2 border-t border-zinc-100">
              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setAll((v) => !v)}>
                {all ? 'Show fewer' : `Show all ${rows.length}`}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
