import { useState } from 'react'
import { Copy, Inbox, Paperclip, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import tx, { errorText } from '@/lib/txApi'
import { Button } from '@/components/ui/button'
import NewDocumentDialog from '@/components/tx/NewDocumentDialog'

function when(iso) {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

const NEW = '__new'
const selectClass = 'h-8 border border-zinc-300 bg-white px-2 text-sm max-w-[260px]'

// Emailed attachments waiting to be filed to a document.
// listings: on the Dashboard, for emails that matched no listing ([{slug, name, deal_type}]).
export default function InboxPanel({ address, items, documents, onChanged, listings = null, dealType = 'listing' }) {
  const [choice, setChoice] = useState({})
  const [naming, setNaming] = useState(null) // { item, slug, dealType }

  const pick = (item, patch) => setChoice((c) => ({ ...c, [item.id]: { ...c[item.id], ...patch } }))
  const baseName = (item) => item.file_name.replace(/\.[^.]+$/, '')

  const startNew = (item, slug = null, type = dealType) => setNaming({ item, slug, dealType: type })

  const fileToExisting = async (item) => {
    const target = choice[item.id]?.document
    if (!target) return toast.error('Choose a document')
    if (target === NEW) return startNew(item)
    const doc = documents.find((d) => d.id === target)
    const body = { document_id: target }
    if (doc?.file_name) {
      if (!window.confirm(`“${doc.name}” already has “${doc.file_name}”. Replace it?`)) return
      body.replace = true
    }
    try {
      await tx.fileInboxItem(item.id, body)
      toast.success(`Filed to “${doc?.name}”`)
      onChanged()
    } catch (err) {
      toast.error(errorText(err, 'Could not file'))
    }
  }

  const fileToNew = async ({ name, addToStarter }) => {
    const { item, slug, dealType: type } = naming
    try {
      await tx.fileInboxItem(item.id, { new_document_name: name, ...(slug ? { property: slug } : {}) })
    } catch (err) {
      toast.error(errorText(err, 'Could not file'))
      return
    }
    let note = ''
    if (addToStarter) {
      try {
        const r = await tx.addStarterItem(type, { name, supplied_by: '', signers: [] })
        note = r.added ? ' and added to the starter list' : ' (already on the starter list)'
      } catch (err) {
        note = `. Not added to the starter list: ${errorText(err, 'error')}`
      }
    }
    toast.success(`Filed as “${name}”${note}`)
    setNaming(null)
    onChanged()
  }

  if (!address && !items.length) return null

  return (
    <div className="border border-zinc-200 bg-zinc-50 p-4 mb-6 space-y-3" data-testid="inbox-panel">
      <div className="flex flex-wrap items-center gap-2 text-sm font-body">
        <Inbox className="h-4 w-4 text-zinc-500" />
        <span className="font-medium text-zinc-900">Email inbox</span>
        {address && (
          <>
            <span className="text-zinc-500">Send or forward files to</span>
            <code className="bg-white border border-zinc-200 px-1.5 py-0.5">{address}</code>
            <button type="button" aria-label="Copy address" onClick={() => { navigator.clipboard?.writeText(address); toast.success('Address copied') }}>
              <Copy className="h-3.5 w-3.5 text-zinc-500" />
            </button>
          </>
        )}
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-zinc-500 font-body">Nothing waiting.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={item.id} className="bg-white border border-zinc-200 p-3 flex flex-wrap items-center gap-3 text-sm font-body">
              <div className="min-w-[220px] flex-1">
                {item.file_name ? (
                  <button type="button" className="inline-flex items-center gap-1 text-sky-700 hover:underline" onClick={() => tx.openInboxFile(item.id).catch(() => toast.error('Could not open file'))}>
                    <Paperclip className="h-3.5 w-3.5" />
                    {item.file_name}
                  </button>
                ) : (
                  <span className="text-zinc-500">No attachment</span>
                )}
                <p className="text-xs text-zinc-500">
                  {item.from} · {when(item.received_at)}
                  {item.subject ? ` · “${item.subject}”` : ''}
                </p>
              </div>
              {item.file_name &&
                (listings ? (
                  <>
                    <select aria-label="Listing" className={selectClass} value={choice[item.id]?.property || ''}
                      onChange={(e) => pick(item, { property: e.target.value })}>
                      <option value="" disabled hidden>Choose a listing</option>
                      {listings.map((l) => <option key={l.slug} value={l.slug}>{l.name}</option>)}
                    </select>
                    <Button size="sm" variant="outline" className="rounded-none h-8 text-xs" onClick={() => {
                      const slug = choice[item.id]?.property
                      if (!slug) return toast.error('Choose a listing')
                      startNew(item, slug, listings.find((l) => l.slug === slug)?.deal_type || 'listing')
                    }}>File</Button>
                  </>
                ) : (
                  <>
                    <select aria-label="Document" className={selectClass} value={choice[item.id]?.document || ''}
                      onChange={(e) => {
                        if (e.target.value === NEW) return startNew(item)
                        pick(item, { document: e.target.value })
                      }}>
                      <option value="" disabled hidden>Choose a document</option>
                      {documents.map((d) => <option key={d.id} value={d.id}>{d.name}{d.file_name ? ' (has a file)' : ''}</option>)}
                      <option value={NEW}>+ New document…</option>
                    </select>
                    <Button size="sm" variant="outline" className="rounded-none h-8 text-xs" onClick={() => fileToExisting(item)}>File</Button>
                  </>
                ))}
              <Button size="sm" variant="ghost" className="h-8 px-2 text-red-600" aria-label="Delete" onClick={async () => {
                if (!window.confirm('Delete this emailed item?')) return
                await tx.deleteInboxItem(item.id)
                onChanged()
              }}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <NewDocumentDialog
        open={Boolean(naming)}
        onOpenChange={(v) => !v && setNaming(null)}
        defaultName={naming ? baseName(naming.item) : ''}
        dealType={naming?.dealType}
        onSubmit={fileToNew}
      />
    </div>
  )
}
