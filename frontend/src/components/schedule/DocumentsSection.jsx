import { useMemo, useState } from 'react'
import { Check, Download, ExternalLink, ListPlus, Mail, Paperclip, Pencil, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import SortHeader from '@/components/ui/SortHeader'
import { useTableSort } from '@/lib/useTableSort'
import DocumentDialog from '@/components/schedule/DocumentDialog'
import InboxPanel from '@/components/tx/InboxPanel'
import RequestDialog from '@/components/tx/RequestDialog'
import PaidDialog from '@/components/tx/PaidDialog'

const STATUS_STYLE = {
  Needed: 'bg-amber-50 text-amber-800 border-amber-200',
  Requested: 'bg-sky-50 text-sky-800 border-sky-200',
  Received: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  'Not applicable': 'bg-zinc-50 text-zinc-500 border-zinc-200',
}

function shortDate(iso) {
  if (!iso) return '—'
  const d = new Date(`${iso}T12:00:00`)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function SignerChip({ signer, onToggle }) {
  const label = signer.signed ? `${signer.role} · ${shortDate(signer.signed_on)}` : signer.role
  const cls = signer.signed
    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
    : 'border-zinc-300 bg-white text-zinc-600'
  const content = (
    <>
      {signer.signed && <Check className="h-3 w-3" />}
      {label}
    </>
  )
  if (!onToggle) {
    return <span className={`inline-flex items-center gap-1 border px-1.5 py-0.5 text-xs ${cls}`}>{content}</span>
  }
  return (
    <button
      type="button"
      title={signer.signed ? 'Click to mark not signed' : 'Click to mark signed today'}
      onClick={onToggle}
      className={`inline-flex items-center gap-1 border px-1.5 py-0.5 text-xs hover:border-zinc-500 ${cls}`}
    >
      {content}
    </button>
  )
}

function todayIso() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

export default function DocumentsSection({
  documents,
  isAdmin,
  onSave,
  onDelete,
  onQuickUpdate,
  onOpenFile,
  onRemoveFile,
  onAddStarter,
  onRequest,
  onExport,
  onInboxChanged,
  inbox = null,
  contacts = [],
  propertyName = '',
  agentName = '',
  dealType = 'listing',
}) {
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [requesting, setRequesting] = useState(null)
  const [paying, setPaying] = useState(null)

  const summary = useMemo(() => {
    const active = documents.filter((d) => d.status !== 'Not applicable')
    const received = active.filter((d) => d.status === 'Received').length
    const unsigned = active.reduce((n, d) => n + (d.signers || []).filter((s) => !s.signed).length, 0)
    return { total: active.length, received, unsigned }
  }, [documents])

  const openNew = () => {
    setEditing(null)
    setDialogOpen(true)
  }

  const openEdit = (doc) => {
    setEditing(doc)
    setDialogOpen(true)
  }

  const toggleSigner = (doc, index) => {
    const signers = doc.signers.map((s, i) =>
      i === index ? { ...s, signed: !s.signed, signed_on: s.signed ? null : todayIso() } : s,
    )
    onQuickUpdate(doc, { signers })
  }

  const STATUS_RANK = { Needed: 0, Requested: 1, Received: 2, 'Not applicable': 3 }
  const { sorted: rows, sort, toggle } = useTableSort(
    documents,
    {
      name: (d) => d.name,
      supplied_by: (d) => d.supplied_by,
      status: (d) => STATUS_RANK[d.status] ?? 0,
      requested: (d) => d.requested_on,
      received: (d) => d.received_on,
      signatures: (d) => (d.signers?.length ? d.signers.filter((s) => !s.signed).length : null),
      file: (d) => d.file_name || d.link_url || null,
      client: (d) => Boolean(d.client_visible),
    },
    'documents',
  )

  const cols = isAdmin ? 9 : 7

  return (
    <section className="max-w-7xl mx-auto px-6 sm:px-10 py-12 sm:py-16 border-t border-zinc-100" id="documents">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-8">
        <div>
          <p className="section-subhead text-zinc-400 mb-2">03 — Documents</p>
          <h2 className="section-heading">Documents</h2>
          <p className="font-body text-zinc-500 text-sm mt-2 max-w-2xl">
            {summary.total > 0
              ? `${summary.received} of ${summary.total} received${
                  summary.unsigned ? ` · ${summary.unsigned} signature${summary.unsigned === 1 ? '' : 's'} outstanding` : ''
                }.`
              : 'No documents yet.'}
            {isAdmin && ' Click a signer to mark it signed. Only documents marked for the client appear on the share link.'}
          </p>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" className="rounded-none text-xs uppercase tracking-widest" onClick={onExport} title="Zip of all files plus a summary page">
              <Download className="h-4 w-4 mr-2" />
              Closing file
            </Button>
            <Button variant="outline" className="rounded-none text-xs uppercase tracking-widest" onClick={onAddStarter}>
              <ListPlus className="h-4 w-4 mr-2" />
              Add starter list
            </Button>
            <Button variant="outline" className="rounded-none text-xs uppercase tracking-widest" onClick={openNew}>
              <Plus className="h-4 w-4 mr-2" />
              Add document
            </Button>
          </div>
        )}
      </div>

      {isAdmin && inbox && (
        <InboxPanel address={inbox.address} items={inbox.items} autoFiled={inbox.auto_filed || []} documents={documents} onChanged={onInboxChanged} dealType={dealType} />
      )}

      <div className="overflow-x-auto border border-zinc-200">
        <table className="w-full text-sm font-body" data-testid="documents-table">
          <thead>
            <tr className="bg-zinc-50 text-left text-xs uppercase tracking-widest text-zinc-500">
              <SortHeader label="Document" column="name" sort={sort} onSort={toggle} className="min-w-[200px]" />
              <SortHeader label="Supplied by" column="supplied_by" sort={sort} onSort={toggle} />
              <SortHeader label="Status" column="status" sort={sort} onSort={toggle} />
              <SortHeader label="Requested" column="requested" sort={sort} onSort={toggle} />
              <SortHeader label="Received" column="received" sort={sort} onSort={toggle} />
              <SortHeader label="Signatures" column="signatures" sort={sort} onSort={toggle} className="min-w-[180px]" />
              <SortHeader label="File" column="file" sort={sort} onSort={toggle} />
              {isAdmin && <SortHeader label="Client" column="client" sort={sort} onSort={toggle} />}
              {isAdmin && <th className="px-4 py-3 w-24" />}
            </tr>
          </thead>
          <tbody>
            {documents.length === 0 ? (
              <tr>
                <td colSpan={cols} className="px-4 py-10 text-center text-zinc-500">
                  {isAdmin ? 'No documents yet. Use Add starter list or Add document.' : 'No documents shared yet.'}
                </td>
              </tr>
            ) : (
              rows.map((d) => (
                <tr key={d.id} className="border-t border-zinc-100 align-top">
                  <td className="px-4 py-3">
                    <p className="text-zinc-950 font-medium">{d.name}</p>
                    {isAdmin && d.supplier_email && <p className="text-xs text-zinc-500">{d.supplier_email}</p>}
                    {d.is_invoice && (
                      <div className="mt-1 flex flex-wrap items-center gap-1 text-xs" data-testid="invoice-badges">
                        <span className="border border-zinc-300 bg-zinc-50 px-1.5 py-0.5 text-zinc-700">Invoice</span>
                        {d.paid ? (
                          <button type="button" disabled={!isAdmin} onClick={() => setPaying(d)}
                            title={isAdmin ? 'Change payment details' : undefined}
                            className="inline-flex items-center gap-1 border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-emerald-800">
                            <Check className="h-3 w-3" />
                            Paid{d.paid_on ? ` ${shortDate(d.paid_on)}` : ''}{d.paid_method ? ` · ${d.paid_method}` : ''}
                          </button>
                        ) : (
                          <button type="button" disabled={!isAdmin} onClick={() => setPaying(d)}
                            title={isAdmin ? 'Mark paid' : undefined}
                            className="border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-amber-800 enabled:hover:border-amber-400">
                            Unpaid
                          </button>
                        )}
                        <span className={`border px-1.5 py-0.5 ${d.payer ? 'border-zinc-300 text-zinc-700' : 'border-dashed border-zinc-300 text-zinc-400'}`}>
                          {d.payer ? `${d.payer} pays` : 'Who pays: not set'}
                        </span>
                      </div>
                    )}
                    {d.notes && <p className="text-xs text-zinc-500 mt-0.5 whitespace-pre-line">{d.notes}</p>}
                  </td>
                  <td className="px-4 py-3 text-zinc-700">{d.supplied_by || '—'}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-block border px-1.5 py-0.5 text-xs whitespace-nowrap ${STATUS_STYLE[d.status] || STATUS_STYLE.Needed}`}>
                      {d.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-zinc-700 whitespace-nowrap">{shortDate(d.requested_on)}</td>
                  <td className="px-4 py-3 text-zinc-700 whitespace-nowrap">{shortDate(d.received_on)}</td>
                  <td className="px-4 py-3">
                    {d.signers?.length ? (
                      <div className="flex flex-wrap gap-1">
                        {d.signers.map((s, i) => (
                          <SignerChip key={`${s.role}-${i}`} signer={s} onToggle={isAdmin ? () => toggleSigner(d, i) : null} />
                        ))}
                      </div>
                    ) : (
                      <span className="text-zinc-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col gap-1">
                      {d.file_name && (
                        <button
                          type="button"
                          onClick={() => onOpenFile(d)}
                          className="inline-flex items-center gap-1 text-left text-sky-700 hover:underline max-w-[180px]"
                          title={d.file_name}
                        >
                          <Paperclip className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{d.file_name}</span>
                        </button>
                      )}
                      {d.link_url && (
                        <a
                          href={d.link_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-sky-700 hover:underline"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Link
                        </a>
                      )}
                      {!d.file_name && !d.link_url && <span className="text-zinc-400">—</span>}
                    </div>
                  </td>
                  {isAdmin && (
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        aria-label={`Client can see ${d.name}`}
                        title="Client can see this document"
                        checked={Boolean(d.client_visible)}
                        onChange={(e) => onQuickUpdate(d, { client_visible: e.target.checked })}
                      />
                    </td>
                  )}
                  {isAdmin && (
                    <td className="px-4 py-3">
                      <div className="flex gap-1">
                        {(d.status === 'Needed' || d.status === 'Requested') && (
                          <Button variant="ghost" size="sm" className="h-8 px-2" aria-label="Request by email" title="Request by email" onClick={() => setRequesting(d)}>
                            <Mail className="h-4 w-4" />
                          </Button>
                        )}
                        <Button variant="ghost" size="sm" className="h-8 px-2" aria-label="Edit" onClick={() => openEdit(d)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2 text-red-600"
                          aria-label="Delete"
                          onClick={() => onDelete(d)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <RequestDialog
        open={Boolean(requesting)}
        onOpenChange={(v) => !v && setRequesting(null)}
        doc={requesting}
        propertyName={propertyName}
        agentName={agentName}
        contacts={contacts}
        onSend={async (form) => {
          const ok = await onRequest(requesting, form)
          if (ok) setRequesting(null)
        }}
      />

      <PaidDialog
        doc={paying}
        onOpenChange={(v) => !v && setPaying(null)}
        onSubmit={async (patch) => {
          await onQuickUpdate(paying, patch)
          setPaying(null)
        }}
      />

      <DocumentDialog
        contacts={contacts}
        dealType={dealType}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        initial={editing}
        onRemoveFile={async (doc) => {
          const updated = await onRemoveFile(doc)
          if (updated) setEditing(updated)
        }}
        onSubmit={async (payload, file, opts) => {
          const ok = await onSave(payload, editing, file, opts)
          if (ok !== false) {
            setDialogOpen(false)
            setEditing(null)
          }
        }}
      />
    </section>
  )
}
