import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, CircleCheck, Paperclip, Pencil, RefreshCw, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import tx, { daysUntil, errorText, shortDate } from '@/lib/txApi'
import { Button } from '@/components/ui/button'
import SortHeader from '@/components/ui/SortHeader'
import { useTableSort } from '@/lib/useTableSort'
import OfferDialog from '@/components/tx/OfferDialog'
import AcceptOfferDialog from '@/components/tx/AcceptOfferDialog'
import ContractReviewDialog from '@/components/tx/ContractReviewDialog'
import { confirmNear } from '../../lib/confirmNear'

export const OFFERS_CHANGED = 'offers-changed' // window event: an inbox item became an offer

// Columns in the table, in this order. "Other terms" and your notes show under the buyer.
const COLUMNS = [
  'buyers', 'purchase_price', 'initial_deposit', 'financing', 'down_payment', 'investigation_contingency',
  'loan_contingency', 'appraisal_contingency', 'sale_contingency', 'close_of_escrow', 'seller_credit',
  'rent_back', 'escalation', 'offer_expires',
]
const MONEY = new Set(['purchase_price', 'initial_deposit', 'seller_credit'])
const DAYS = new Set(['investigation_contingency', 'loan_contingency', 'appraisal_contingency'])

const isNone = (v) => /^(none|waived|no\b|n\/a)/i.test(v.trim())

function moneyValue(v) {
  if (!v) return null
  if (isNone(v)) return 0
  const m = /\$?\s*([\d,]+(?:\.\d+)?)/.exec(v)
  return m ? Number(m[1].replace(/,/g, '')) : v
}

function daysValue(v) {
  if (!v) return null
  if (isNone(v)) return 0
  const m = /(\d+)\s*day/i.exec(v)
  return m ? Number(m[1]) : v
}

function closeValue(v) {
  if (!v) return null
  const d = /(\d{4}-\d{2}-\d{2})/.exec(v)
  if (d) return daysUntil(d[1])
  return daysValue(v)
}

function sortValue(key, v) {
  if (MONEY.has(key)) return moneyValue(v)
  if (DAYS.has(key)) return daysValue(v)
  if (key === 'close_of_escrow') return closeValue(v)
  return v || null
}

function show(key, v) {
  if (!v) return '—'
  if (key === 'close_of_escrow' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return shortDate(v)
  return v
}

export default function OffersSection({ slug, onChanged }) {
  const [fields, setFields] = useState([])
  const [offers, setOffers] = useState([])
  const [uploading, setUploading] = useState(false)
  const [editing, setEditing] = useState(null)
  const [accepting, setAccepting] = useState(null)
  const [extract, setExtract] = useState(null)
  const fileRef = useRef(null)

  const load = useCallback(async () => {
    if (!slug) return
    try {
      const res = await tx.listOffers(slug)
      setFields(res.fields)
      setOffers(res.offers)
    } catch {
      /* the section stays as it was */
    }
  }, [slug])

  useEffect(() => {
    load()
    window.addEventListener(OFFERS_CHANGED, load)
    return () => window.removeEventListener(OFFERS_CHANGED, load)
  }, [load])

  // While Claude reads, check again every few seconds.
  const reading = offers.some((o) => o.status === 'reading')
  useEffect(() => {
    if (!reading) return undefined
    const t = setInterval(load, 4000)
    return () => clearInterval(t)
  }, [reading, load])

  const upload = async (list) => {
    const files = Array.from(list || [])
    if (!files.length) return
    setUploading(true)
    try {
      await tx.uploadOffers(slug, files)
      toast.success(`Claude is reading ${files.length === 1 ? 'the offer' : `${files.length} offers`}. This can take a minute or two.`)
    } catch (err) {
      toast.error(errorText(err, 'Could not upload'))
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
      load()
    }
  }

  const readAgain = async (o) => {
    if (o.edited && !(await confirmNear('Read it again? Your changes to the terms will be replaced.', { confirmLabel: 'Read again' }))) return
    try {
      await tx.readOffer(o.id)
    } catch (err) {
      toast.error(errorText(err, 'Could not start'))
    }
    load()
  }

  const remove = async (o) => {
    if (!(await confirmNear(`Delete the offer from ${o.terms.buyers || o.file_name} and its PDF?`, { confirmLabel: 'Delete' }))) return
    try {
      await tx.deleteOffer(o.id)
      toast.success('Offer deleted')
    } catch (err) {
      toast.error(errorText(err, 'Could not delete'))
    }
    load()
  }

  const save = async (body) => {
    try {
      await tx.updateOffer(editing.id, body)
      toast.success('Offer saved')
      setEditing(null)
    } catch (err) {
      toast.error(errorText(err, 'Could not save'))
    }
    load()
  }

  const accept = async (body) => {
    const o = accepting
    try {
      const res = await tx.acceptOffer(o.id, body)
      setAccepting(null)
      setExtract(res.extract)
      toast.success('Offer accepted. Check what Claude read, then press Apply.')
    } catch (err) {
      toast.error(errorText(err, 'Could not accept'), { duration: 10000 })
      if (err?.response?.status === 502) setAccepting(null)
    }
    load()
    onChanged?.()
  }

  const unaccept = async (o) => {
    if (!(await confirmNear('Take the accepted mark off this offer? Deadlines, contacts and the contract in Documents stay as they are.', { confirmLabel: 'Take it off' }))) return
    try {
      await tx.unacceptOffer(o.id)
    } catch (err) {
      toast.error(errorText(err, 'Could not save'))
    }
    load()
  }

  const label = Object.fromEntries(fields.map((f) => [f.key, f.label]))
  const accessors = Object.fromEntries(COLUMNS.map((k) => [k, (o) => (o.status === 'ready' ? sortValue(k, o.terms[k]) : null)]))
  accessors.received = (o) => o.received_on
  const { sorted, sort, toggle } = useTableSort(offers, accessors, 'offers')

  return (
    <section className="max-w-7xl mx-auto px-6 sm:px-10 py-12 sm:py-16 border-t border-zinc-100" id="offers" data-testid="offers-section">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <p className="section-subhead text-zinc-400 mb-2">Only you see this</p>
          <h2 className="section-heading">Offers</h2>
          <p className="font-body text-zinc-500 text-sm mt-2 max-w-2xl">
            Upload each offer as a PDF, or click Offer next to an emailed PDF in the Documents inbox. Claude reads the
            terms. Check them against the PDF before you use them. Click a column header to sort. Accept puts the
            winning offer’s contract in Documents and its dates in Deadlines after you check them.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input ref={fileRef} type="file" multiple accept="application/pdf,.pdf" className="hidden" onChange={(e) => upload(e.target.files)} />
          <Button variant="outline" className="rounded-none text-xs uppercase tracking-widest" disabled={uploading} onClick={() => fileRef.current?.click()}>
            <Upload className="h-4 w-4 mr-2" />
            {uploading ? 'Uploading…' : 'Upload offers'}
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto border border-zinc-200">
        <table className="w-full text-sm font-body" data-testid="offers-table">
          <thead>
            <tr className="bg-zinc-50 text-left text-xs uppercase tracking-widest text-zinc-500">
              {COLUMNS.map((k) => (
                <SortHeader key={k} label={label[k] || k} column={k} sort={sort} onSort={toggle}
                  className={k === 'buyers' ? 'min-w-[200px]' : 'whitespace-nowrap'} />
              ))}
              <SortHeader label="Received" column="received" sort={sort} onSort={toggle} className="whitespace-nowrap" />
              <th className="px-4 py-3 w-40" />
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS.length + 2} className="px-4 py-10 text-center text-zinc-500">No offers yet.</td>
              </tr>
            ) : (
              sorted.map((o) => (
                <tr key={o.id} className={`border-t border-zinc-100 align-top ${o.accepted_on ? 'bg-emerald-50' : ''}`} data-testid="offer-row">
                  {o.status === 'ready' ? (
                    COLUMNS.map((k) =>
                      k === 'buyers' ? (
                        <td key={k} className="px-4 py-3">
                          <button type="button" className="text-left font-medium text-zinc-900 hover:underline" onClick={() => setEditing(o)}>
                            {o.terms.buyers || o.file_name}
                          </button>
                          {o.accepted_on && (
                            <p className="text-xs font-medium text-emerald-800 inline-flex items-center gap-1">
                              <CircleCheck className="h-3 w-3" />
                              Accepted {shortDate(o.accepted_on)}
                              <button type="button" className="font-normal text-zinc-500 hover:underline ml-1" onClick={() => unaccept(o)}>Undo</button>
                            </p>
                          )}
                          {o.terms.buyer_agent && <p className="text-xs text-zinc-500">{o.terms.buyer_agent}</p>}
                          {o.terms.other_terms && <p className="text-xs text-zinc-600 mt-1">{o.terms.other_terms}</p>}
                          {o.notes && <p className="text-xs text-sky-800 mt-1">Note: {o.notes}</p>}
                          {o.warnings.length > 0 && (
                            <p className="text-xs text-amber-800 mt-1 inline-flex items-center gap-1" title={o.warnings.join('\n')}>
                              <AlertTriangle className="h-3 w-3" />
                              {o.warnings.length} thing{o.warnings.length === 1 ? '' : 's'} to check
                            </p>
                          )}
                        </td>
                      ) : (
                        <td key={k} className={`px-4 py-3 text-zinc-700 ${k === 'purchase_price' ? 'font-medium text-zinc-900 whitespace-nowrap' : ''}`}>
                          {show(k, o.terms[k])}
                        </td>
                      ),
                    )
                  ) : (
                    <td colSpan={COLUMNS.length} className="px-4 py-3">
                      <span className="inline-flex items-center gap-1 text-zinc-900">
                        <Paperclip className="h-3.5 w-3.5" />
                        {o.file_name}
                      </span>
                      {o.status === 'reading' ? (
                        <p className="text-xs text-zinc-500">Claude is reading this offer…</p>
                      ) : (
                        <p className="text-xs text-red-700">{o.error || 'Could not read this offer'}</p>
                      )}
                    </td>
                  )}
                  <td className="px-4 py-3 whitespace-nowrap text-zinc-700">{o.received_on ? shortDate(o.received_on) : '—'}</td>
                  <td className="px-2 py-2 whitespace-nowrap text-right">
                    <Button size="sm" variant="ghost" className="h-8 px-2" aria-label="Open the PDF" title="Open the PDF"
                      onClick={() => tx.openOfferFile(o.id).catch(() => toast.error('Could not open file'))}>
                      <Paperclip className="h-4 w-4" />
                    </Button>
                    {o.status === 'ready' && (
                      <Button size="sm" variant="outline" className="h-8 px-2 rounded-none text-xs mr-1" title="Accept this offer"
                        data-testid="accept-offer" onClick={() => setAccepting(o)}>
                        <CircleCheck className="h-4 w-4 mr-1" />
                        {o.accepted_on ? 'Read contract' : 'Accept'}
                      </Button>
                    )}
                    {o.status === 'ready' && (
                      <Button size="sm" variant="ghost" className="h-8 px-2" aria-label="Edit" title="Check and edit" onClick={() => setEditing(o)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                    )}
                    {o.status !== 'reading' && (
                      <Button size="sm" variant="ghost" className="h-8 px-2" aria-label="Read again" title="Read again" onClick={() => readAgain(o)}>
                        <RefreshCw className="h-4 w-4" />
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" className="h-8 px-2 text-red-600" aria-label="Delete" title="Delete" onClick={() => remove(o)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <OfferDialog
        open={Boolean(editing)}
        onOpenChange={(v) => !v && setEditing(null)}
        offer={editing}
        fields={fields}
        onSubmit={save}
      />
      <AcceptOfferDialog
        open={Boolean(accepting)}
        onOpenChange={(v) => !v && setAccepting(null)}
        offer={accepting}
        onSubmit={accept}
      />
      <ContractReviewDialog
        open={Boolean(extract)}
        onOpenChange={(v) => !v && setExtract(null)}
        extract={extract}
        title="Check the accepted contract"
        onApply={async (body) => {
          try {
            const res = await tx.applyContract(slug, body)
            toast.success(`Saved: ${res.applied.join(', ') || 'nothing ticked'}`)
            setExtract(null)
            onChanged?.()
          } catch (err) {
            toast.error(errorText(err, 'Could not apply'))
          }
        }}
      />
    </section>
  )
}
