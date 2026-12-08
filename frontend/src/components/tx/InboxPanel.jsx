import { useState } from 'react'
import { Copy, Inbox, Paperclip, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import tx, { errorText } from '@/lib/txApi'
import { Button } from '@/components/ui/button'

function when(iso) {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

// Emailed attachments waiting to be filed to a document.
export default function InboxPanel({ address, items, documents, onChanged, listings = null }) {
  const [choice, setChoice] = useState({})

  const fileItem = async (item) => {
    const pick = choice[item.id] || {}
    const target = pick.document || ''
    const body = { property: pick.property || undefined }
    if (target === '__new') {
      const name = window.prompt('Name of the new document', item.file_name.replace(/\.[^.]+$/, ''))
      if (!name) return
      body.new_document_name = name
    } else if (target) {
      body.document_id = target
      const doc = documents.find((d) => d.id === target)
      if (doc?.file_name) {
        if (!window.confirm(`“${doc.name}” already has “${doc.file_name}”. Replace it?`)) return
        body.replace = true
      }
    } else {
      toast.error('Choose a document')
      return
    }
    try {
      await tx.fileInboxItem(item.id, body)
      toast.success('Filed')
      onChanged()
    } catch (err) {
      toast.error(errorText(err, 'Could not file'))
    }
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
              {item.file_name && (
                <>
                  {listings && (
                    <select className="h-8 border border-zinc-300 bg-white px-2 text-sm" value={choice[item.id]?.property || ''}
                      onChange={(e) => setChoice({ ...choice, [item.id]: { ...choice[item.id], property: e.target.value } })}>
                      <option value="">Listing…</option>
                      {listings.map((l) => <option key={l.slug} value={l.slug}>{l.name}</option>)}
                    </select>
                  )}
                  {!listings && (
                    <select className="h-8 border border-zinc-300 bg-white px-2 text-sm max-w-[260px]" value={choice[item.id]?.document || ''}
                      onChange={(e) => setChoice({ ...choice, [item.id]: { ...choice[item.id], document: e.target.value } })}>
                      <option value="">File to document…</option>
                      {documents.map((d) => <option key={d.id} value={d.id}>{d.name}{d.file_name ? ' (has a file)' : ''}</option>)}
                      <option value="__new">New document…</option>
                    </select>
                  )}
                  {listings ? (
                    <Button size="sm" variant="outline" className="rounded-none h-8 text-xs" onClick={async () => {
                      const slug = choice[item.id]?.property
                      if (!slug) return toast.error('Choose a listing')
                      const name = window.prompt('Name of the new document', item.file_name.replace(/\.[^.]+$/, ''))
                      if (!name) return
                      try {
                        await tx.fileInboxItem(item.id, { property: slug, new_document_name: name })
                        toast.success('Filed')
                        onChanged()
                      } catch (err) {
                        toast.error(errorText(err, 'Could not file'))
                      }
                    }}>File</Button>
                  ) : (
                    <Button size="sm" variant="outline" className="rounded-none h-8 text-xs" onClick={() => fileItem(item)}>File</Button>
                  )}
                </>
              )}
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
    </div>
  )
}
