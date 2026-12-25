import { useState } from 'react'
import { Check, Copy, HandCoins, Inbox, Paperclip, Trash2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import tx, { errorText } from '@/lib/txApi'
import { Button } from '@/components/ui/button'
import NewDocumentDialog from '@/components/tx/NewDocumentDialog'
import { OFFERS_CHANGED } from '@/components/tx/OffersSection'
import { confirmNear } from '../../lib/confirmNear'

function when(iso) {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

const NEW = '__new'
const SUGGESTED_NEW = '__suggested_new'
const selectClass = 'h-8 border border-zinc-300 bg-white px-2 text-sm max-w-[260px]'

// Emailed attachments waiting to be filed to a document.
// listings: on the Dashboard, for emails that matched no listing ([{slug, name, deal_type}]).
export default function InboxPanel({ address, items, autoFiled = [], documents, onChanged, listings = null, dealType = 'listing' }) {
  const [choice, setChoice] = useState({})
  const [naming, setNaming] = useState(null) // { item, slug, dealType, name }

  const pick = (item, patch) => setChoice((c) => ({ ...c, [item.id]: { ...c[item.id], ...patch } }))
  const baseName = (item) => item.file_name.replace(/\.[^.]+$/, '')

  const startNew = (item, slug = null, type = dealType, name = '') => setNaming({ item, slug, dealType: type, name })

  // The app's suggestion is preselected until you pick something else.
  const suggested = (item) => {
    const s = item.suggestion
    if (!s) return ''
    if (s.document_id) return documents.some((d) => d.id === s.document_id) ? s.document_id : ''
    return SUGGESTED_NEW
  }
  const current = (item) => choice[item.id]?.document ?? suggested(item)

  const fileToExisting = async (item) => {
    const target = current(item)
    if (!target) return toast.error('Choose a document')
    if (target === NEW) return startNew(item)
    if (target === SUGGESTED_NEW) return startNew(item, null, dealType, item.suggestion.document_name)
    const doc = documents.find((d) => d.id === target)
    const body = { document_id: target }
    if (doc?.file_name) {
      if (!(await confirmNear(`“${doc.name}” already has “${doc.file_name}”. Replace it?`, { confirmLabel: 'Replace' }))) return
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

  const isPdf = (item) => item.file_type === 'application/pdf' || /\.pdf$/i.test(item.file_name || '')
  const toOffer = async (item) => {
    try {
      await tx.inboxToOffer(item.id)
      toast.success(`Added “${item.file_name}” to Offers. Claude is reading it.`)
      window.dispatchEvent(new Event(OFFERS_CHANGED))
      onChanged()
    } catch (err) {
      toast.error(errorText(err, 'Could not add as an offer'))
    }
  }

  const undo = async (item) => {
    try {
      await tx.undoInboxItem(item.id)
      toast.success(`Moved “${item.file_name}” back to the inbox`)
      onChanged()
    } catch (err) {
      toast.error(errorText(err, 'Could not undo'))
    }
  }
  const accept = async (item) => {
    try {
      await tx.confirmInboxItem(item.id)
      onChanged()
    } catch (err) {
      toast.error(errorText(err, 'Could not save'))
    }
  }

  if (!address && !items.length && !autoFiled.length) return null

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
      {autoFiled.length > 0 && (
        <ul className="space-y-2" data-testid="inbox-auto-filed">
          {autoFiled.map((item) => (
            <li key={item.id} className="bg-white border border-emerald-200 p-3 flex flex-wrap items-center gap-3 text-sm font-body">
              <div className="min-w-[220px] flex-1">
                <button type="button" className="inline-flex items-center gap-1 text-sky-700 hover:underline" onClick={() => tx.openInboxFile(item.id).catch(() => toast.error('Could not open file'))}>
                  <Paperclip className="h-3.5 w-3.5" />
                  {item.file_name}
                </button>
                <p className="text-xs text-zinc-500">
                  Filed automatically to <span className="text-zinc-900">“{item.filed_document_name || 'a document'}”</span> · {item.from} · {when(item.received_at)}
                </p>
              </div>
              <Button size="sm" variant="outline" className="rounded-none h-8 text-xs" onClick={() => accept(item)}>
                <Check className="h-3.5 w-3.5 mr-1" />OK
              </Button>
              <Button size="sm" variant="outline" className="rounded-none h-8 text-xs" onClick={() => undo(item)}>
                <Undo2 className="h-3.5 w-3.5 mr-1" />Undo
              </Button>
            </li>
          ))}
        </ul>
      )}
      {items.length === 0 ? (
        autoFiled.length ? null : <p className="text-xs text-zinc-500 font-body">Nothing waiting.</p>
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
                {!listings && item.suggestion && (
                  <p className="text-xs text-emerald-700">
                    Suggested: {item.suggestion.document_id ? '' : 'new document '}“{item.suggestion.document_name}”
                    {item.suggestion.invoice ? ' (invoice)' : ''}. Click File to accept.
                  </p>
                )}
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
                    <select aria-label="Document" className={selectClass} value={current(item)}
                      onChange={(e) => {
                        if (e.target.value === NEW) return startNew(item)
                        pick(item, { document: e.target.value })
                      }}>
                      <option value="" disabled hidden>Choose a document</option>
                      {documents.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}{d.file_name ? ' (has a file)' : ''}{item.suggestion?.document_id === d.id ? ' (suggested)' : ''}
                        </option>
                      ))}
                      {item.suggestion && !item.suggestion.document_id && (
                        <option value={SUGGESTED_NEW}>+ New: {item.suggestion.document_name} (suggested)</option>
                      )}
                      <option value={NEW}>+ New document…</option>
                    </select>
                    <Button size="sm" variant="outline" className="rounded-none h-8 text-xs" onClick={() => fileToExisting(item)}>File</Button>
                    {dealType === 'listing' && isPdf(item) && (
                      <Button size="sm" variant="outline" className="rounded-none h-8 text-xs" title="Add this PDF to Offers" onClick={() => toOffer(item)}>
                        <HandCoins className="h-3.5 w-3.5 mr-1" />Offer
                      </Button>
                    )}
                  </>
                ))}
              <Button size="sm" variant="ghost" className="h-8 px-2 text-red-600" aria-label="Delete" onClick={async () => {
                if (!(await confirmNear('Delete this emailed item?', { confirmLabel: 'Delete' }))) return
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
        defaultName={naming ? naming.name || baseName(naming.item) : ''}
        dealType={naming?.dealType}
        onSubmit={fileToNew}
      />
    </div>
  )
}
