import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, Download, HardDrive, Mail, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { toast, Toaster } from 'sonner'
import { ADMIN_KEY } from '@/lib/scheduleApi'
import { getAgentProfile } from '@/lib/agentAuth'
import tx, { CONTACT_ROLES, contactLabel, errorText, shortDate } from '@/lib/txApi'
import InboxPanel from '@/components/tx/InboxPanel'
import IntakePanel from '@/components/tx/IntakePanel'
import AllListingsCalendar from '@/components/tx/AllListingsCalendar'
import { Button } from '@/components/ui/button'
import SortHeader from '@/components/ui/SortHeader'
import { useTableSort } from '@/lib/useTableSort'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { confirmNear } from '../lib/confirmNear'

const section = 'max-w-7xl mx-auto px-6 sm:px-10 py-10 border-t border-zinc-100'
const btn = 'rounded-none text-xs uppercase tracking-widest'

function dueText(n) {
  if (n === null || n === undefined) return ''
  if (n < 0) return `${-n} day${n === -1 ? '' : 's'} late`
  if (n === 0) return 'today'
  return `in ${n} day${n === 1 ? '' : 's'}`
}

function ListingsTable({ rows: allRows, onOpen }) {
  const { sorted: rows, sort, toggle } = useTableSort(
    allRows,
    {
      name: (r) => r.name,
      deadline: (r) => r.next_deadline?.days,
      late: (r) => r.overdue_deadlines?.length || 0,
      event: (r) => r.next_event?.date,
      documents: (r) => (r.docs_total ? r.docs_total - (r.docs_received || 0) : null),
      signatures: (r) => r.signatures_outstanding || 0,
      inbox: (r) => r.inbox || 0,
    },
    'dashboard_listings',
  )
  return (
    <div className="overflow-x-auto border border-zinc-200">
      <table className="w-full text-sm font-body" data-testid="dashboard-table">
        <thead>
          <tr className="bg-zinc-50 text-left text-xs uppercase tracking-widest text-zinc-500">
            <SortHeader label="Listing" column="name" sort={sort} onSort={toggle} />
            <SortHeader label="Next deadline" column="deadline" sort={sort} onSort={toggle} />
            <SortHeader label="Late" column="late" sort={sort} onSort={toggle} />
            <SortHeader label="Next event" column="event" sort={sort} onSort={toggle} />
            <SortHeader label="Documents" column="documents" sort={sort} onSort={toggle} />
            <SortHeader label="Signatures" column="signatures" sort={sort} onSort={toggle} />
            <SortHeader label="Inbox" column="inbox" sort={sort} onSort={toggle} />
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={7} className="px-4 py-10 text-center text-zinc-500">No listings.</td>
            </tr>
          ) : (
            rows.map((r) => (
              <tr key={r.slug} className="border-t border-zinc-100 align-top">
                <td className="px-4 py-3">
                  <button type="button" className="text-zinc-950 font-medium hover:underline text-left" onClick={() => onOpen(r.slug)}>
                    {r.name}
                  </button>
                  <p className="text-xs text-zinc-500">
                    {r.active === false && <span className="text-zinc-700 font-medium">Closed · </span>}
                    {r.deal_type === 'purchase' ? 'Purchase' : 'Listing'}
                    {r.acceptance_date ? ` · accepted ${shortDate(r.acceptance_date)}` : ''}
                  </p>
                </td>
                <td className="px-4 py-3">
                  {r.next_deadline ? (
                    <>
                      <p className="text-zinc-900">{r.next_deadline.name}</p>
                      <p className={`text-xs ${r.next_deadline.days <= 3 ? 'text-amber-700 font-medium' : 'text-zinc-500'}`}>
                        {shortDate(r.next_deadline.due_on, true)}, {dueText(r.next_deadline.days)}
                      </p>
                    </>
                  ) : (
                    <span className="text-zinc-400">—</span>
                  )}
                </td>
                <td className="px-4 py-3">
                  {r.overdue_deadlines.length ? (
                    <ul className="text-red-700 text-xs space-y-0.5">
                      {r.overdue_deadlines.map((d) => (
                        <li key={d.name}>
                          {d.name} ({shortDate(d.due_on)})
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-zinc-400">—</span>
                  )}
                </td>
                <td className="px-4 py-3">
                  {r.next_event ? (
                    <>
                      <p className="text-zinc-900">{r.next_event.title}</p>
                      <p className="text-xs text-zinc-500">
                        {shortDate(r.next_event.date, true)}
                        {r.next_event.time ? ` ${r.next_event.time}` : ''}
                      </p>
                    </>
                  ) : (
                    <span className="text-zinc-400">—</span>
                  )}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  {r.docs_total ? (
                    <>
                      <p className="text-zinc-900">
                        {r.docs_received} of {r.docs_total} received
                      </p>
                      {r.docs_overdue > 0 && <p className="text-xs text-red-700">{r.docs_overdue} requested, no reply</p>}
                    </>
                  ) : (
                    <span className="text-zinc-400">—</span>
                  )}
                </td>
                <td className="px-4 py-3 text-zinc-900">{r.signatures_outstanding || <span className="text-zinc-400">—</span>}</td>
                <td className="px-4 py-3 text-zinc-900">{r.inbox || <span className="text-zinc-400">—</span>}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}

const emptyContact = { name: '', company: '', role: '', phone: '', email: '', notes: '' }

function ContactsEditor({ contacts, onChanged }) {
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(emptyContact)
  const [filter, setFilter] = useState('')

  const open = (c) => {
    setEditing(c || {})
    setForm(c ? { ...emptyContact, ...c } : emptyContact)
  }

  const q = filter.trim().toLowerCase()
  const filtered = contacts
    .filter((c) => !q || [c.name, c.company, c.role, c.email, c.phone].join(' ').toLowerCase().includes(q))
    .sort((a, b) => contactLabel(a).localeCompare(contactLabel(b)))
  const { sorted: shown, sort, toggle } = useTableSort(
    filtered,
    {
      name: (c) => contactLabel(c),
      role: (c) => c.role,
      phone: (c) => c.phone,
      email: (c) => c.email,
    },
    'dashboard_contacts',
  )

  const save = async (e) => {
    e.preventDefault()
    if (!form.name.trim() && !form.company.trim()) return
    const body = { name: form.name, company: form.company, role: form.role, phone: form.phone, email: form.email, notes: form.notes }
    try {
      if (editing?.id) await tx.updateContact(editing.id, body)
      else await tx.createContact(body)
      setEditing(null)
      onChanged()
    } catch (err) {
      toast.error(errorText(err, 'Could not save contact'))
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search contacts" className="rounded-none max-w-xs h-9" />
        <Button variant="outline" className={btn} onClick={() => open(null)}>
          <Plus className="h-4 w-4 mr-2" />
          Add contact
        </Button>
      </div>
      <div className="overflow-x-auto border border-zinc-200">
        <table className="w-full text-sm font-body" data-testid="contacts-editor">
          <thead>
            <tr className="bg-zinc-50 text-left text-xs uppercase tracking-widest text-zinc-500">
              <SortHeader label="Name" column="name" sort={sort} onSort={toggle} />
              <SortHeader label="Role" column="role" sort={sort} onSort={toggle} />
              <SortHeader label="Phone" column="phone" sort={sort} onSort={toggle} />
              <SortHeader label="Email" column="email" sort={sort} onSort={toggle} />
              <th className="px-4 py-3 w-24" />
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-zinc-500">No contacts.</td>
              </tr>
            ) : (
              shown.map((c) => (
                <tr key={c.id} className="border-t border-zinc-100 align-top">
                  <td className="px-4 py-3 text-zinc-950 font-medium">{contactLabel(c)}</td>
                  <td className="px-4 py-3 text-zinc-700">{c.role || '—'}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{c.phone || '—'}</td>
                  <td className="px-4 py-3">{c.email || '—'}</td>
                  <td className="px-4 py-3">
                    <div className="flex gap-1">
                      <Button variant="ghost" size="sm" className="h-8 px-2" aria-label="Edit" onClick={() => open(c)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2 text-red-600"
                        aria-label="Delete"
                        onClick={async () => {
                          if (!(await confirmNear(`Delete ${contactLabel(c)}? It is also removed from every listing.`, { confirmLabel: 'Delete' }))) return
                          try {
                            await tx.deleteContact(c.id)
                            onChanged()
                          } catch (err) {
                            toast.error(errorText(err, 'Could not delete'))
                          }
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <Dialog open={Boolean(editing)} onOpenChange={(v) => !v && setEditing(null)}>
        <DialogContent className="rounded-none border-zinc-300 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-light">{editing?.id ? 'Edit contact' : 'Add contact'}</DialogTitle>
          </DialogHeader>
          <form className="space-y-3" onSubmit={save}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                ['name', 'Name', 'text'],
                ['company', 'Company', 'text'],
                ['phone', 'Phone', 'tel'],
                ['email', 'Email', 'email'],
              ].map(([k, l, t]) => (
                <div key={k}>
                  <Label htmlFor={`dc-${k}`}>{l}</Label>
                  <Input id={`dc-${k}`} type={t} value={form[k] || ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} className="mt-1 rounded-none" />
                </div>
              ))}
            </div>
            <div>
              <Label htmlFor="dc-role">Usual role</Label>
              <Input id="dc-role" list="dc-role-options" value={form.role || ''} onChange={(e) => setForm({ ...form, role: e.target.value })} className="mt-1 rounded-none" />
              <datalist id="dc-role-options">
                {CONTACT_ROLES.map((r) => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </div>
            <div>
              <Label htmlFor="dc-notes">Notes</Label>
              <Input id="dc-notes" value={form.notes || ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="mt-1 rounded-none" />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" className="rounded-none" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit" className="rounded-none">
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

function StarterListEditor({ dealType, title, items, onSaved }) {
  const [rows, setRows] = useState([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setRows((items || []).map((x) => ({ name: x.name, supplied_by: x.supplied_by || '', signers: (x.signers || []).join(', ') })))
  }, [items])

  const update = (i, k, v) => setRows((r) => r.map((row, j) => (j === i ? { ...row, [k]: v } : row)))

  const save = async () => {
    setSaving(true)
    try {
      await tx.saveStarterList(
        dealType,
        rows
          .filter((r) => r.name.trim())
          .map((r) => ({
            name: r.name.trim(),
            supplied_by: r.supplied_by.trim(),
            signers: r.signers.split(',').map((s) => s.trim()).filter(Boolean),
          })),
      )
      toast.success(`${title} saved`)
      onSaved()
    } catch (err) {
      toast.error(errorText(err, 'Could not save list'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="border border-zinc-200 bg-zinc-50 p-4 space-y-3">
      <p className="overline text-zinc-500">{title}</p>
      <div className="space-y-2">
        <div className="hidden sm:grid grid-cols-[2fr_1fr_2fr_auto] gap-2 text-xs uppercase tracking-widest text-zinc-500">
          <span>Document</span>
          <span>Supplied by</span>
          <span>Signers (commas)</span>
          <span className="w-8" />
        </div>
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-1 sm:grid-cols-[2fr_1fr_2fr_auto] gap-2">
            <Input aria-label="Document" value={r.name} onChange={(e) => update(i, 'name', e.target.value)} className="rounded-none h-9 bg-white" />
            <Input aria-label="Supplied by" value={r.supplied_by} onChange={(e) => update(i, 'supplied_by', e.target.value)} className="rounded-none h-9 bg-white" />
            <Input aria-label="Signers" value={r.signers} onChange={(e) => update(i, 'signers', e.target.value)} className="rounded-none h-9 bg-white" />
            <Button variant="ghost" size="sm" className="h-9 px-2 text-red-600" aria-label="Remove" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" className="rounded-none text-xs" onClick={() => setRows([...rows, { name: '', supplied_by: '', signers: '' }])}>
          <Plus className="h-3.5 w-3.5 mr-1" />
          Add row
        </Button>
        <Button size="sm" className="rounded-none text-xs" onClick={save} disabled={saving}>
          {saving ? 'Saving…' : 'Save list'}
        </Button>
      </div>
      <p className="text-xs text-zinc-500 font-body">Changes apply to new listings and to Add starter list. Existing documents do not change.</p>
    </div>
  )
}

function JobsPanel() {
  const [preview, setPreview] = useState(null)
  const [backup, setBackup] = useState(null)
  const [busy, setBusy] = useState('')

  const loadJobs = useCallback(() => {
    tx.remindersPreview().then(setPreview).catch(() => setPreview({}))
    tx.backupStatus().then(setBackup).catch(() => setBackup(null))
  }, [])

  useEffect(() => {
    loadJobs()
  }, [loadJobs])

  const recipients = preview ? Object.entries(preview) : []
  const last = backup?.last

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="border border-zinc-200 p-4 space-y-3" data-testid="reminders-panel">
        <div className="flex items-center gap-2">
          <Mail className="h-4 w-4 text-zinc-500" />
          <p className="font-medium text-sm font-body">Daily reminders</p>
        </div>
        <p className="text-xs text-zinc-500 font-body">Sent each morning to the notify email of each listing. This is what today’s email contains.</p>
        {preview === null ? (
          <p className="text-sm text-zinc-500">Loading…</p>
        ) : recipients.length === 0 ? (
          <p className="text-sm text-zinc-500">Nothing to send today.</p>
        ) : (
          recipients.map(([to, listings]) => (
            <div key={to} className="text-sm font-body">
              <p className="text-zinc-500 text-xs">To {to}</p>
              {listings.map((l) => (
                <div key={l.slug} className="mt-1">
                  <p className="font-medium text-zinc-900">{l.property}</p>
                  <ul className="list-disc pl-5 text-zinc-700">
                    {l.items.map((it, i) => (
                      <li key={i}>{it}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ))
        )}
        <Button
          variant="outline"
          className={btn}
          disabled={busy === 'remind' || recipients.length === 0}
          onClick={async () => {
            setBusy('remind')
            try {
              const r = await tx.remindersSend()
              if (r.errors?.length) toast.error(`Sent ${r.sent}. Errors: ${r.errors.join('; ')}`)
              else toast.success(`Sent ${r.sent} email${r.sent === 1 ? '' : 's'}`)
            } catch (err) {
              toast.error(errorText(err, 'Could not send'))
            } finally {
              setBusy('')
            }
          }}
        >
          Send now
        </Button>
      </div>

      <div className="border border-zinc-200 p-4 space-y-3" data-testid="backup-panel">
        <div className="flex items-center gap-2">
          <HardDrive className="h-4 w-4 text-zinc-500" />
          <p className="font-medium text-sm font-body">Backups</p>
        </div>
        {backup === null ? (
          <p className="text-sm text-zinc-500">Loading…</p>
        ) : (
          <div className="text-sm font-body space-y-1">
            <p className="text-zinc-700">
              Google Drive: {backup.drive_configured ? `set up, keeps the last ${backup.keep}` : 'not set up'}
            </p>
            {last ? (
              <p className={last.ok ? 'text-emerald-700' : 'text-red-700'}>
                Last run {new Date(last.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}:{' '}
                {last.ok ? `${last.file} (${Math.round((last.size || 0) / 1024)} KB)` : last.error}
              </p>
            ) : (
              <p className="text-zinc-500">No backup has run yet.</p>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            className={btn}
            disabled={busy === 'backup' || !backup?.drive_configured}
            onClick={async () => {
              setBusy('backup')
              const t = toast.loading('Backing up to Google Drive…')
              try {
                const r = await tx.backupRun()
                if (r.ok) toast.success('Backup done', { id: t })
                else toast.error(r.error || 'Backup failed', { id: t })
              } catch (err) {
                toast.error(errorText(err, 'Backup failed'), { id: t })
              } finally {
                setBusy('')
                loadJobs()
              }
            }}
          >
            <RefreshCw className="h-4 w-4 mr-2" />
            Back up now
          </Button>
          <Button
            variant="outline"
            className={btn}
            onClick={() => tx.backupDownload().catch(() => toast.error('Could not download'))}
          >
            <Download className="h-4 w-4 mr-2" />
            Download backup
          </Button>
        </div>
      </div>
    </div>
  )
}

export default function DashboardPage() {
  const navigate = useNavigate()
  const isAdmin = Boolean(localStorage.getItem(ADMIN_KEY))
  const isSuperAdmin = Boolean(getAgentProfile()?.is_super_admin)
  const [rows, setRows] = useState(null)
  const [contacts, setContacts] = useState([])
  const [unmatched, setUnmatched] = useState([])
  const [starter, setStarter] = useState(null)
  const [calendar, setCalendar] = useState(null)
  const [showClosed, setShowClosed] = useState(false)

  const load = useCallback(async () => {
    try {
      const [dash, cts, cal] = await Promise.all([
        tx.dashboard(),
        tx.listContacts().catch(() => []),
        tx.allCalendar().catch(() => ({ listings: [], events: [] })),
      ])
      setRows(dash)
      setCalendar(cal)
      setContacts(cts)
    } catch (err) {
      toast.error(errorText(err, 'Could not load dashboard'))
      setRows([])
    }
    if (isSuperAdmin) {
      tx.listUnmatched().then(setUnmatched).catch(() => setUnmatched([]))
      tx.getStarterLists().then(setStarter).catch(() => setStarter(null))
    }
  }, [isSuperAdmin])

  useEffect(() => {
    if (isAdmin) load()
  }, [isAdmin, load])

  if (!isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center font-body text-zinc-600 px-6">
        <p>
          Admin access required.{' '}
          <Link to="/" className="text-blue-600 underline">
            Back to schedule
          </Link>
        </p>
      </div>
    )
  }

  const listings = (rows || []).map((r) => ({ slug: r.slug, name: r.name, deal_type: r.deal_type }))
  const open = (slug) => navigate(`/?property=${encodeURIComponent(slug)}`)
  const closedCount = (rows || []).filter((r) => r.active === false).length
  const shownRows = (rows || []).filter((r) => showClosed || r.active !== false)

  return (
    <div className="min-h-screen bg-white">
      <Toaster position="top-center" />
      <div className="max-w-7xl mx-auto px-6 sm:px-10 pt-10 pb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link to="/" className="inline-flex items-center gap-1 text-xs uppercase tracking-widest text-zinc-500 hover:text-zinc-950 mb-3">
            <ArrowLeft className="h-3.5 w-3.5" />
            Back
          </Link>
          <h1 className="section-heading">Dashboard</h1>
          <p className="font-body text-zinc-500 text-sm mt-2">All your listings in one place. Click a listing to open it.</p>
        </div>
        <Button variant="outline" className={btn} onClick={load}>
          <RefreshCw className="h-4 w-4 mr-2" />
          Refresh
        </Button>
      </div>

      <section className="max-w-7xl mx-auto px-6 sm:px-10 pb-10">
        <p className="section-subhead text-zinc-400 mb-2">Email in</p>
        <h2 className="font-display text-2xl font-light mb-4">New transactions by email</h2>
        <IntakePanel listings={listings} isSuperAdmin={isSuperAdmin} onCreated={(res) => open(res.property_slug)} />
      </section>

      <section className="max-w-7xl mx-auto px-6 sm:px-10 pb-10">
        <p className="section-subhead text-zinc-400 mb-2">Calendar</p>
        <h2 className="font-display text-2xl font-light mb-1">All active listings</h2>
        <p className="font-body text-zinc-500 text-sm mb-4">Each listing has its own color. Click an event to open its listing.</p>
        {calendar === null ? (
          <p className="text-sm text-zinc-500 font-body">Loading…</p>
        ) : (
          <AllListingsCalendar data={calendar} onOpen={open} />
        )}
      </section>

      <section className={section}>
        <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
          <div>
            <p className="section-subhead text-zinc-400 mb-2">Listings</p>
            <h2 className="font-display text-2xl font-light">{showClosed ? 'All listings' : 'Active listings'}</h2>
          </div>
          {closedCount > 0 && (
            <label className="flex items-center gap-2 text-sm font-body text-zinc-700">
              <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
              Show closed listings ({closedCount})
            </label>
          )}
        </div>
        {rows === null ? (
          <p className="text-sm text-zinc-500 font-body">Loading…</p>
        ) : (
          <ListingsTable rows={shownRows} onOpen={open} />
        )}
      </section>

      {isSuperAdmin && unmatched.length > 0 && (
        <section className={section}>
          <p className="section-subhead text-zinc-400 mb-2">Email in</p>
          <h2 className="font-display text-2xl font-light mb-4">Emails not matched to a listing</h2>
          <InboxPanel address="" items={unmatched} documents={[]} listings={listings} onChanged={load} />
        </section>
      )}

      <section className={section}>
        <p className="section-subhead text-zinc-400 mb-2">Contacts</p>
        <h2 className="font-display text-2xl font-light mb-4">Saved contacts</h2>
        <ContactsEditor contacts={contacts} onChanged={load} />
      </section>

      {isSuperAdmin && (
        <section className={section}>
          <p className="section-subhead text-zinc-400 mb-2">Automatic jobs</p>
          <h2 className="font-display text-2xl font-light mb-4">Reminders and backups</h2>
          <JobsPanel />
        </section>
      )}

      {isSuperAdmin && starter && (
        <section className={`${section} pb-20`}>
          <p className="section-subhead text-zinc-400 mb-2">Starter lists</p>
          <h2 className="font-display text-2xl font-light mb-4">Starter document lists</h2>
          <div className="grid grid-cols-1 gap-6">
            <StarterListEditor dealType="listing" title="Listing (seller side)" items={starter.listing} onSaved={load} />
            <StarterListEditor dealType="purchase" title="Purchase (buyer side)" items={starter.purchase} onSaved={load} />
          </div>
        </section>
      )}
    </div>
  )
}
