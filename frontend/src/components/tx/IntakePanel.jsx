import { useCallback, useEffect, useState } from 'react'
import { Copy, FilePlus2, Paperclip, RefreshCw, X } from 'lucide-react'
import { toast } from 'sonner'
import tx, { errorText } from '@/lib/txApi'
import { Button } from '@/components/ui/button'
import IntakeReviewDialog from '@/components/tx/IntakeReviewDialog'
import AllowedSenders from '@/components/tx/AllowedSenders'
import { confirmNear } from '@/lib/confirmNear'

const TYPE = { listing_agreement: 'Listing agreement', purchase_agreement: 'Purchase agreement', other: 'Not an agreement' }

function when(iso) {
  const d = iso ? new Date(iso) : null
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''
}

// Dashboard: listing agreements and purchase agreements emailed to new@, waiting for review.
export default function IntakePanel({ listings, onCreated, isSuperAdmin = false }) {
  const [data, setData] = useState(null)
  const [sendersKey, setSendersKey] = useState(0)
  const [reviewing, setReviewing] = useState(null)

  const load = useCallback(() => tx.listIntakes().then(setData).catch(() => setData({ address: '', items: [] })), [])
  useEffect(() => { load() }, [load])

  const reading = (data?.items || []).some((i) => i.status === 'reading')
  useEffect(() => {
    if (!reading) return undefined
    const t = setInterval(load, 8000)
    return () => clearInterval(t)
  }, [reading, load])

  if (!data) return null
  if (!data.address && !data.items.length) {
    return <p className="text-sm font-body text-zinc-500">Email-in is not set up on this server, so this is not available.</p>
  }

  const act = async (fn, msg) => {
    try {
      await fn()
      if (msg) toast.success(msg)
    } catch (err) {
      toast.error(errorText(err, 'Could not do that'))
    }
    load()
  }

  return (
    <div className="space-y-3" data-testid="intake-panel">
      <p className="text-sm font-body text-zinc-600 flex flex-wrap items-center gap-2">
        <FilePlus2 className="h-4 w-4 text-zinc-500" />
        Forward a listing agreement or a purchase agreement (as a PDF) to
        <span className="font-mono text-zinc-900">{data.address || 'new@ (email-in is not set up)'}</span>
        {data.address && (
          <button type="button" aria-label="Copy address" className="text-zinc-500 hover:text-zinc-900"
            onClick={() => navigator.clipboard?.writeText(data.address).then(() => toast.success('Address copied'))}>
            <Copy className="h-4 w-4" />
          </button>
        )}
      </p>
      {data.items.length === 0 ? (
        <p className="text-sm font-body text-zinc-500">Nothing waiting.</p>
      ) : (
        <ul className="space-y-2">
          {data.items.map((i) => (
            <li key={i.id} className="border border-zinc-200 p-3 flex flex-wrap items-center justify-between gap-3" data-testid="intake-item">
              <div className="min-w-0 space-y-0.5 font-body">
                <button type="button" className="inline-flex items-center gap-1 text-sky-700 hover:underline text-sm" onClick={() => tx.openIntakeFile(i.id)}>
                  <Paperclip className="h-3.5 w-3.5" />
                  {i.file_name}
                </button>
                <p className="text-xs text-zinc-500">{i.from} · {when(i.received_at)}</p>
                {i.status === 'ready' && (
                  <p className="text-sm text-zinc-900">
                    {TYPE[i.document_type] || 'Read'}
                    {i.extract?.property_address ? ` · ${i.extract.property_address}` : ''}
                    {i.match ? <span className="text-zinc-500"> · matches “{i.match.name}”</span> : ''}
                  </p>
                )}
                {i.status === 'reading' && <p className="text-sm text-zinc-600">Reading the PDF. This takes about a minute.</p>}
                {i.status === 'held' && <p className="text-sm text-amber-800">From a sender the app does not know. It was not read.</p>}
                {i.status === 'failed' && <p className="text-sm text-red-700">{i.error || 'Could not read the PDF.'}</p>}
              </div>
              <div className="flex items-center gap-2">
                {i.status === 'ready' && (
                  <Button size="sm" className="rounded-none h-8 text-xs" onClick={() => setReviewing(i)}>Review</Button>
                )}
                {i.status === 'held' && isSuperAdmin && (
                  <Button size="sm" className="rounded-none h-8 text-xs"
                    onClick={() => act(() => tx.trustIntakeSender(i.id), 'Sender added to the allowed senders').then(() => setSendersKey((k) => k + 1))}>
                    Always read from this sender
                  </Button>
                )}
                {(i.status === 'held' || i.status === 'failed') && (
                  <Button size="sm" variant="outline" className="rounded-none h-8 text-xs" onClick={() => act(() => tx.readIntake(i.id))}>
                    <RefreshCw className="h-3.5 w-3.5 mr-1" />
                    {i.status === 'held' ? 'Read this one' : 'Read again'}
                  </Button>
                )}
                <Button size="sm" variant="ghost" className="h-8 px-2 text-zinc-500" aria-label="Remove"
                  onClick={async () => {
                    if (!(await confirmNear('Remove this from the list? Nothing is made from it.', { confirmLabel: 'Remove' }))) return
                    act(() => tx.dismissIntake(i.id), 'Removed')
                  }}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {isSuperAdmin && data.address && <AllowedSenders refreshKey={sendersKey} />}
      <IntakeReviewDialog
        open={Boolean(reviewing)}
        onOpenChange={(o) => !o && setReviewing(null)}
        intake={reviewing}
        listings={listings}
        onCreated={(res) => {
          setReviewing(null)
          load()
          onCreated?.(res)
        }}
      />
    </div>
  )
}
