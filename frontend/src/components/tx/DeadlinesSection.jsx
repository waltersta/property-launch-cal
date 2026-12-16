import { useEffect, useRef, useState } from 'react'
import { FileSearch, ListPlus, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import api from '@/lib/scheduleApi'
import tx, { daysUntil, errorText, shortDate } from '@/lib/txApi'
import { Button } from '@/components/ui/button'
import SortHeader from '@/components/ui/SortHeader'
import { useTableSort } from '@/lib/useTableSort'
import { Input } from '@/components/ui/input'
import ContractReviewDialog from '@/components/tx/ContractReviewDialog'
import DeadlineDialog from '@/components/tx/DeadlineDialog'
import { confirmNear } from '../../lib/confirmNear'

function leftLabel(d) {
  if (d.done) return { text: d.done_on ? `Done ${shortDate(d.done_on)}` : 'Done', cls: 'text-emerald-700' }
  if (!d.due_on) return { text: 'No date yet', cls: 'text-zinc-400' }
  const n = daysUntil(d.due_on)
  if (n < 0) return { text: `${-n} day${n === -1 ? '' : 's'} late`, cls: 'text-red-700 font-medium' }
  if (n === 0) return { text: 'Today', cls: 'text-red-700 font-medium' }
  return { text: `In ${n} day${n === 1 ? '' : 's'}`, cls: n <= 3 ? 'text-amber-700 font-medium' : 'text-zinc-700' }
}

function money(v) {
  const n = Number(String(v).replace(/[^0-9.]/g, ''))
  return Number.isFinite(n) && n > 0 ? `$${n.toLocaleString('en-US')}` : v
}

function ruleLabel(d) {
  if (d.basis === 'date') return 'Fixed date'
  if (d.days === null || d.days === undefined) return 'Days not set'
  return `${d.days} day${d.days === 1 ? '' : 's'} after acceptance`
}

export default function DeadlinesSection({ slug, config, deadlines, isAdmin, onChanged }) {
  const [terms, setTerms] = useState({ acceptance_date: '', purchase_price: '', initial_deposit: '', roll_to_business_day: false })
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [extract, setExtract] = useState(null)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [reading, setReading] = useState(false)
  const fileRef = useRef(null)

  useEffect(() => {
    if (!config) return
    setTerms({
      acceptance_date: config.acceptance_date || '',
      purchase_price: config.purchase_price || '',
      initial_deposit: config.initial_deposit || '',
      roll_to_business_day: Boolean(config.roll_to_business_day),
    })
  }, [config])

  const saveTerms = async () => {
    try {
      await api.updateConfig(slug, { ...terms, acceptance_date: terms.acceptance_date || null })
      toast.success('Contract terms saved')
      onChanged()
    } catch (err) {
      toast.error(errorText(err, 'Could not save'))
    }
  }

  const readContract = async (file) => {
    if (!file) return
    setReading(true)
    const t = toast.loading('Reading the contract. This can take a minute or two.')
    try {
      const res = await tx.parseContract(slug, file)
      setExtract(res.extract)
      setReviewOpen(true)
      toast.success('Contract read. Check the dates.', { id: t })
    } catch (err) {
      toast.error(errorText(err, 'Could not read the contract'), { id: t, duration: 10000 })
    } finally {
      setReading(false)
      onChanged()
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const reopenLast = async () => {
    try {
      const res = await tx.lastContract(slug)
      if (!res.extract) {
        toast.info('No contract has been read for this listing yet')
        return
      }
      setExtract(res.extract)
      setReviewOpen(true)
    } catch (err) {
      toast.error(errorText(err, 'Could not load'))
    }
  }

  const quick = async (d, patch) => {
    try {
      await tx.updateDeadline(d.id, patch)
    } catch (err) {
      toast.error(errorText(err, 'Could not save'))
    }
    onChanged()
  }

  const visible = isAdmin ? deadlines : deadlines.filter((d) => d.client_visible)
  const { sorted: shown, sort, toggle } = useTableSort(
    visible,
    {
      name: (d) => d.name,
      rule: (d) => ruleLabel(d),
      due: (d) => d.due_on,
      status: (d) => (d.done ? 100000 : d.due_on ? daysUntil(d.due_on) : null),
      done: (d) => Boolean(d.done),
      client: (d) => Boolean(d.client_visible),
    },
    'deadlines',
  )

  return (
    <section className="max-w-7xl mx-auto px-6 sm:px-10 py-12 sm:py-16 border-t border-zinc-100" id="deadlines">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <p className="section-subhead text-zinc-400 mb-2">02 — Deadlines</p>
          <h2 className="section-heading">Deadlines</h2>
          <p className="font-body text-zinc-500 text-sm mt-2 max-w-2xl">
            {config?.acceptance_date
              ? `Acceptance ${shortDate(config.acceptance_date, true)}, ${config.acceptance_date.slice(0, 4)}.`
              : 'No acceptance date yet.'}
            {config?.purchase_price ? ` Price ${money(config.purchase_price)}.` : ''}
            {isAdmin && ' Deadlines with a date also appear on the calendar.'}
          </p>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap gap-2">
            <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => readContract(e.target.files?.[0])} />
            <Button variant="outline" className="rounded-none text-xs uppercase tracking-widest" disabled={reading} onClick={() => fileRef.current?.click()}>
              <FileSearch className="h-4 w-4 mr-2" />
              {reading ? 'Reading…' : 'Read contract'}
            </Button>
            <Button variant="outline" className="rounded-none text-xs uppercase tracking-widest" onClick={async () => {
              const { added } = await tx.addStarterDeadlines(slug)
              toast.success(added ? `Added ${added} deadlines` : 'Starter deadlines are already here')
              onChanged()
            }}>
              <ListPlus className="h-4 w-4 mr-2" />
              Starter deadlines
            </Button>
            <Button variant="outline" className="rounded-none text-xs uppercase tracking-widest" onClick={() => { setEditing(null); setDialogOpen(true) }}>
              <Plus className="h-4 w-4 mr-2" />
              Add deadline
            </Button>
          </div>
        )}
      </div>

      {isAdmin && (
        <div className="border border-zinc-200 bg-zinc-50 p-4 mb-6 flex flex-wrap items-end gap-4 text-sm font-body">
          <label className="space-y-1">
            <span className="block text-xs uppercase tracking-widest text-zinc-500">Acceptance date</span>
            <Input type="date" className="rounded-none h-9 w-44 bg-white" value={terms.acceptance_date} onChange={(e) => setTerms({ ...terms, acceptance_date: e.target.value })} />
          </label>
          <label className="space-y-1">
            <span className="block text-xs uppercase tracking-widest text-zinc-500">Purchase price</span>
            <Input className="rounded-none h-9 w-40 bg-white" value={terms.purchase_price} onChange={(e) => setTerms({ ...terms, purchase_price: e.target.value })} />
          </label>
          <label className="space-y-1">
            <span className="block text-xs uppercase tracking-widest text-zinc-500">Initial deposit</span>
            <Input className="rounded-none h-9 w-36 bg-white" value={terms.initial_deposit} onChange={(e) => setTerms({ ...terms, initial_deposit: e.target.value })} />
          </label>
          <label className="flex items-center gap-2 max-w-xs">
            <input type="checkbox" checked={terms.roll_to_business_day} onChange={(e) => setTerms({ ...terms, roll_to_business_day: e.target.checked })} />
            <span>Move a day-count deadline that lands on a weekend or US federal holiday to the next business day</span>
          </label>
          <Button variant="outline" size="sm" className="rounded-none text-xs uppercase tracking-widest" onClick={saveTerms}>Save terms</Button>
          <button type="button" className="text-xs text-sky-700 hover:underline" onClick={reopenLast}>Review last contract reading</button>
        </div>
      )}

      <div className="overflow-x-auto border border-zinc-200">
        <table className="w-full text-sm font-body" data-testid="deadlines-table">
          <thead>
            <tr className="bg-zinc-50 text-left text-xs uppercase tracking-widest text-zinc-500">
              <SortHeader label="Deadline" column="name" sort={sort} onSort={toggle} className="min-w-[220px]" />
              {isAdmin && <SortHeader label="Rule" column="rule" sort={sort} onSort={toggle} />}
              <SortHeader label="Due" column="due" sort={sort} onSort={toggle} />
              <SortHeader label="Status" column="status" sort={sort} onSort={toggle} />
              {isAdmin && <SortHeader label="Done" column="done" sort={sort} onSort={toggle} />}
              {isAdmin && <SortHeader label="Client" column="client" sort={sort} onSort={toggle} />}
              {isAdmin && <th className="px-4 py-3 w-24" />}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr>
                <td colSpan={isAdmin ? 7 : 3} className="px-4 py-10 text-center text-zinc-500">
                  {isAdmin ? 'No deadlines yet. Use Read contract, Starter deadlines or Add deadline.' : 'No deadlines yet.'}
                </td>
              </tr>
            ) : (
              shown.map((d) => {
                const left = leftLabel(d)
                return (
                  <tr key={d.id} className={`border-t border-zinc-100 align-top ${d.done ? 'text-zinc-400' : ''}`}>
                    <td className="px-4 py-3">
                      <p className={`font-medium ${d.done ? 'line-through text-zinc-400' : 'text-zinc-950'}`}>{d.name}</p>
                      {d.notes && <p className="text-xs text-zinc-500 mt-0.5">{d.notes}</p>}
                    </td>
                    {isAdmin && <td className="px-4 py-3 text-zinc-600 whitespace-nowrap">{ruleLabel(d)}</td>}
                    <td className="px-4 py-3 whitespace-nowrap">{d.due_on ? shortDate(d.due_on, true) : '—'}</td>
                    <td className={`px-4 py-3 whitespace-nowrap ${left.cls}`}>{left.text}</td>
                    {isAdmin && (
                      <td className="px-4 py-3">
                        <input type="checkbox" aria-label={`${d.name} done`} checked={d.done} onChange={(e) => quick(d, { done: e.target.checked })} />
                      </td>
                    )}
                    {isAdmin && (
                      <td className="px-4 py-3">
                        <input type="checkbox" aria-label={`Client can see ${d.name}`} checked={d.client_visible} onChange={(e) => quick(d, { client_visible: e.target.checked })} />
                      </td>
                    )}
                    {isAdmin && (
                      <td className="px-4 py-3">
                        <div className="flex gap-1">
                          <Button variant="ghost" size="sm" className="h-8 px-2" aria-label="Edit" onClick={() => { setEditing(d); setDialogOpen(true) }}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="sm" className="h-8 px-2 text-red-600" aria-label="Delete" onClick={async () => {
                            if (!(await confirmNear(`Delete “${d.name}” and its calendar entry?`, { confirmLabel: 'Delete' }))) return
                            await tx.deleteDeadline(d.id)
                            onChanged()
                          }}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      <DeadlineDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        initial={editing}
        onSubmit={async (payload) => {
          try {
            if (editing) await tx.updateDeadline(editing.id, payload)
            else await tx.createDeadline(slug, payload)
            setDialogOpen(false)
            onChanged()
          } catch (err) {
            toast.error(errorText(err, 'Could not save deadline'))
          }
        }}
      />
      <ContractReviewDialog
        open={reviewOpen}
        onOpenChange={setReviewOpen}
        extract={extract}
        onApply={async (body) => {
          try {
            const res = await tx.applyContract(slug, body)
            toast.success(`Saved: ${res.applied.join(', ') || 'nothing ticked'}`)
            setReviewOpen(false)
            onChanged()
          } catch (err) {
            toast.error(errorText(err, 'Could not apply'))
          }
        }}
      />
    </section>
  )
}
