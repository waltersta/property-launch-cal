import { useEffect, useRef, useState } from 'react'
import { Paperclip, Plus, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { DOCUMENT_SOURCES, DOCUMENT_STATUSES, SIGNER_ROLES } from '@/lib/scheduleApi'
import ContactPicker from '@/components/tx/ContactPicker'
import { contactLabel } from '@/lib/txApi'
import StarterCheckbox from '@/components/tx/StarterCheckbox'
import { PAYERS, PAYMENT_METHODS } from '@/lib/invoice'

const empty = {
  name: '',
  supplied_by: '',
  supplier_email: '',
  status: 'Needed',
  requested_on: '',
  received_on: '',
  signers: [],
  client_visible: false,
  link_url: '',
  notes: '',
  is_invoice: false,
  payer: '',
  paid: false,
  paid_on: '',
  paid_method: '',
}

function todayIso() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

const selectClass = 'mt-1 w-full border border-zinc-300 px-3 py-2 text-sm bg-white'

export default function DocumentDialog({ open, onOpenChange, initial, onSubmit, onRemoveFile, contacts = [], dealType = 'listing' }) {
  const [form, setForm] = useState(empty)
  const [addToStarter, setAddToStarter] = useState(false)
  const [file, setFile] = useState(null)
  const [saving, setSaving] = useState(false)
  const fileRef = useRef(null)

  useEffect(() => {
    if (!open) return
    setFile(null)
    setAddToStarter(false)
    setForm(
      initial
        ? {
            name: initial.name || '',
            supplied_by: initial.supplied_by || '',
            supplier_email: initial.supplier_email || '',
            status: initial.status || 'Needed',
            requested_on: initial.requested_on || '',
            received_on: initial.received_on || '',
            signers: (initial.signers || []).map((s) => ({ ...s, signed_on: s.signed_on || '' })),
            client_visible: Boolean(initial.client_visible),
            link_url: initial.link_url || '',
            notes: initial.notes || '',
            is_invoice: Boolean(initial.is_invoice),
            payer: initial.payer || '',
            paid: Boolean(initial.paid),
            paid_on: initial.paid_on || '',
            paid_method: initial.paid_method || '',
          }
        : empty,
    )
  }, [open, initial])

  const update = (key, value) => setForm((f) => ({ ...f, [key]: value }))

  const updateStatus = (status) =>
    setForm((f) => ({
      ...f,
      status,
      requested_on: status === 'Requested' && !f.requested_on ? todayIso() : f.requested_on,
      received_on: status === 'Received' && !f.received_on ? todayIso() : f.received_on,
    }))

  const updateSigner = (index, patch) =>
    setForm((f) => ({
      ...f,
      signers: f.signers.map((s, i) => {
        if (i !== index) return s
        const next = { ...s, ...patch }
        if (patch.signed === true && !next.signed_on) next.signed_on = todayIso()
        if (patch.signed === false) next.signed_on = ''
        return next
      }),
    }))

  const addSigner = () => {
    const used = new Set(form.signers.map((s) => s.role))
    const role = SIGNER_ROLES.find((r) => !used.has(r)) || ''
    update('signers', [...form.signers, { role, signed: false, signed_on: '' }])
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!form.name.trim()) return
    setSaving(true)
    try {
      await onSubmit(
        {
          name: form.name.trim(),
          supplied_by: form.supplied_by.trim(),
          supplier_email: form.supplier_email.trim(),
          status: form.status,
          requested_on: form.requested_on || null,
          received_on: form.received_on || null,
          signers: form.signers
            .filter((s) => s.role.trim())
            .map((s) => ({ role: s.role.trim(), signed: Boolean(s.signed), signed_on: s.signed ? s.signed_on || null : null })),
          client_visible: form.client_visible,
          link_url: form.link_url.trim(),
          notes: form.notes.trim(),
          is_invoice: form.is_invoice,
          payer: form.is_invoice ? form.payer.trim() : '',
          paid: form.is_invoice && form.paid,
          paid_on: form.is_invoice && form.paid ? form.paid_on || todayIso() : null,
          paid_method: form.is_invoice && form.paid ? form.paid_method.trim() : '',
        },
        file,
        { addToStarter: !initial && addToStarter },
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-none border-zinc-300 sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-light">
            {initial ? 'Edit document' : 'Add document'}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label htmlFor="doc-name">Document</Label>
            <Input
              id="doc-name"
              value={form.name}
              onChange={(e) => update('name', e.target.value)}
              className="mt-1 rounded-none"
              placeholder="e.g. Preliminary title report"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="doc-source">Supplied by</Label>
              <Input
                id="doc-source"
                list="doc-source-options"
                value={form.supplied_by}
                onChange={(e) => update('supplied_by', e.target.value)}
                className="mt-1 rounded-none"
              />
              <datalist id="doc-source-options">
                {DOCUMENT_SOURCES.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
              <div className="mt-1">
                <ContactPicker
                  contacts={contacts}
                  onPick={(c) => setForm((f) => ({ ...f, supplied_by: contactLabel(c), supplier_email: c.email || f.supplier_email }))}
                />
              </div>
            </div>
            <div className="sm:col-span-2 -mt-1">
              <Label htmlFor="doc-source-email">Supplier email</Label>
              <Input
                id="doc-source-email"
                type="email"
                value={form.supplier_email}
                onChange={(e) => update('supplier_email', e.target.value)}
                className="mt-1 rounded-none"
                placeholder="Used by the Request button"
              />
            </div>
            <div>
              <Label htmlFor="doc-status">Status</Label>
              <select
                id="doc-status"
                value={form.status}
                onChange={(e) => updateStatus(e.target.value)}
                className={selectClass}
              >
                {DOCUMENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="doc-requested">Requested</Label>
              <Input
                id="doc-requested"
                type="date"
                value={form.requested_on}
                onChange={(e) => update('requested_on', e.target.value)}
                className="mt-1 rounded-none"
              />
            </div>
            <div>
              <Label htmlFor="doc-received">Received</Label>
              <Input
                id="doc-received"
                type="date"
                value={form.received_on}
                onChange={(e) => update('received_on', e.target.value)}
                className="mt-1 rounded-none"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="overline text-zinc-500">Signatures</p>
              <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={addSigner}>
                <Plus className="h-3.5 w-3.5 mr-1" />
                Add signer
              </Button>
            </div>
            {form.signers.length === 0 ? (
              <p className="text-xs text-zinc-500 font-body">No signatures needed.</p>
            ) : (
              <>
                <datalist id="doc-signer-options">
                  {SIGNER_ROLES.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
                {form.signers.map((s, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    <Input
                      aria-label="Signer"
                      list="doc-signer-options"
                      value={s.role}
                      onChange={(e) => updateSigner(i, { role: e.target.value })}
                      className="rounded-none h-9 flex-1 min-w-[140px]"
                    />
                    <label className="inline-flex items-center gap-1.5 text-sm font-body">
                      <input
                        type="checkbox"
                        checked={Boolean(s.signed)}
                        onChange={(e) => updateSigner(i, { signed: e.target.checked })}
                      />
                      Signed
                    </label>
                    <Input
                      aria-label="Date signed"
                      type="date"
                      value={s.signed_on || ''}
                      disabled={!s.signed}
                      onChange={(e) => updateSigner(i, { signed_on: e.target.value })}
                      className="rounded-none h-9 w-[150px]"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-9 px-2 text-red-600"
                      aria-label="Remove signer"
                      onClick={() => update('signers', form.signers.filter((_, j) => j !== i))}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </>
            )}
          </div>

          <div className="space-y-2">
            <p className="overline text-zinc-500">File or link</p>
            {initial?.file_name && !file && (
              <div className="flex items-center gap-2 text-sm font-body">
                <Paperclip className="h-4 w-4 text-zinc-500" />
                <span className="truncate">{initial.file_name}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-red-600"
                  onClick={() => onRemoveFile?.(initial)}
                >
                  Remove file
                </Button>
              </div>
            )}
            <div className="flex items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                className="hidden"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-none text-xs"
                onClick={() => fileRef.current?.click()}
              >
                <Paperclip className="h-3.5 w-3.5 mr-1" />
                {initial?.file_name ? 'Replace file' : 'Attach file'}
              </Button>
              {file && (
                <span className="inline-flex items-center gap-1 text-sm font-body truncate">
                  {file.name}
                  <button type="button" aria-label="Clear file" onClick={() => setFile(null)}>
                    <X className="h-3.5 w-3.5 text-zinc-500" />
                  </button>
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-500 font-body">Up to 25 MB.</p>
            <Input
              aria-label="Link"
              type="url"
              value={form.link_url}
              onChange={(e) => update('link_url', e.target.value)}
              className="rounded-none"
              placeholder="https:// link (DocuSign, Dropbox, Google Drive…)"
            />
          </div>

          <div className="space-y-2" data-testid="invoice-fields">
            <label className="flex items-center gap-2 text-sm font-body">
              <input type="checkbox" checked={form.is_invoice} onChange={(e) => update('is_invoice', e.target.checked)} />
              This is an invoice
            </label>
            {form.is_invoice && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-l-2 border-zinc-200 pl-3">
                <div className="sm:col-span-2">
                  <Label htmlFor="doc-payer">Who pays</Label>
                  <Input id="doc-payer" list="doc-payer-options" value={form.payer}
                    onChange={(e) => update('payer', e.target.value)} className="mt-1 rounded-none" placeholder="e.g. Seller" />
                  <datalist id="doc-payer-options">
                    {PAYERS.map((p) => <option key={p} value={p} />)}
                  </datalist>
                </div>
                <label className="sm:col-span-2 flex items-center gap-2 text-sm font-body">
                  <input type="checkbox" checked={form.paid}
                    onChange={(e) => setForm((f) => ({ ...f, paid: e.target.checked, paid_on: e.target.checked && !f.paid_on ? todayIso() : f.paid_on }))} />
                  Paid
                </label>
                {form.paid && (
                  <>
                    <div>
                      <Label htmlFor="doc-paid-on">Date paid</Label>
                      <Input id="doc-paid-on" type="date" value={form.paid_on}
                        onChange={(e) => update('paid_on', e.target.value)} className="mt-1 rounded-none" />
                    </div>
                    <div>
                      <Label htmlFor="doc-paid-method">How paid</Label>
                      <Input id="doc-paid-method" list="doc-paid-method-options" value={form.paid_method}
                        onChange={(e) => update('paid_method', e.target.value)} className="mt-1 rounded-none" placeholder="e.g. Check" />
                      <datalist id="doc-paid-method-options">
                        {PAYMENT_METHODS.map((m) => <option key={m} value={m} />)}
                      </datalist>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          <div>
            <Label htmlFor="doc-notes">Notes</Label>
            <textarea
              id="doc-notes"
              rows={2}
              value={form.notes}
              onChange={(e) => update('notes', e.target.value)}
              className="mt-1 w-full border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>

          <label className="flex items-center gap-2 text-sm font-body">
            <input
              type="checkbox"
              checked={form.client_visible}
              onChange={(e) => update('client_visible', e.target.checked)}
            />
            Client can see this document
          </label>

          {!initial && <StarterCheckbox checked={addToStarter} onChange={setAddToStarter} dealType={dealType} />}

          <DialogFooter sticky>
            <Button type="button" variant="outline" className="rounded-none" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" className="rounded-none" disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
