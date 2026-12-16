import { useEffect, useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import tx, { CONTACT_ROLES, contactLabel, errorText } from '@/lib/txApi'
import { Button } from '@/components/ui/button'
import SortHeader from '@/components/ui/SortHeader'
import { useTableSort } from '@/lib/useTableSort'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import ContactPicker from '@/components/tx/ContactPicker'
import { confirmNear } from '../../lib/confirmNear'

const emptyContact = { name: '', company: '', role: '', phone: '', email: '', notes: '' }

function ContactDialog({ open, onOpenChange, contacts, initial, onSubmit }) {
  const [c, setC] = useState(emptyContact)
  const [role, setRole] = useState('')
  const [clientVisible, setClientVisible] = useState(false)
  const [existingId, setExistingId] = useState(null)

  useEffect(() => {
    if (!open) return
    if (initial) {
      setC({ ...emptyContact, ...initial.contact })
      setRole(initial.role || '')
      setClientVisible(Boolean(initial.client_visible))
      setExistingId(initial.contact.id)
    } else {
      setC(emptyContact)
      setRole('')
      setClientVisible(false)
      setExistingId(null)
    }
  }, [open, initial])

  const field = (k, labelText, type = 'text') => (
    <div>
      <Label htmlFor={`c-${k}`}>{labelText}</Label>
      <Input id={`c-${k}`} type={type} value={c[k] || ''} onChange={(e) => setC({ ...c, [k]: e.target.value })} className="mt-1 rounded-none" />
    </div>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-none border-zinc-300 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-light">{initial ? 'Edit contact' : 'Add contact'}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (!c.name.trim() && !c.company.trim()) return
            onSubmit({ contact: c, existingId, role: role.trim(), client_visible: clientVisible })
          }}
        >
          {!initial && (
            <ContactPicker
              contacts={contacts}
              label="Choose a saved contact"
              onPick={(picked) => {
                setC({ ...emptyContact, ...picked })
                setExistingId(picked.id)
                setRole(picked.role || '')
              }}
            />
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {field('name', 'Name')}
            {field('company', 'Company')}
            {field('phone', 'Phone', 'tel')}
            {field('email', 'Email', 'email')}
          </div>
          <div>
            <Label htmlFor="c-role">Role in this deal</Label>
            <Input id="c-role" list="contact-role-options" value={role} onChange={(e) => setRole(e.target.value)} className="mt-1 rounded-none" />
            <datalist id="contact-role-options">
              {CONTACT_ROLES.map((r) => <option key={r} value={r} />)}
            </datalist>
          </div>
          {field('notes', 'Notes')}
          <label className="flex items-center gap-2 text-sm font-body">
            <input type="checkbox" checked={clientVisible} onChange={(e) => setClientVisible(e.target.checked)} />
            Client can see this contact
          </label>
          {existingId && (
            <p className="text-xs text-zinc-500 font-body">Changes to name, company, phone and email update the saved contact everywhere.</p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-none" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" className="rounded-none">Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export default function ContactsSection({ slug, listingContacts, contacts, isAdmin, onChanged }) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const visible = isAdmin ? listingContacts : listingContacts.filter((x) => x.client_visible)
  const { sorted: shown, sort, toggle } = useTableSort(
    visible,
    {
      role: (lc) => lc.role,
      name: (lc) => contactLabel(lc.contact),
      phone: (lc) => lc.contact?.phone,
      email: (lc) => lc.contact?.email,
      client: (lc) => Boolean(lc.client_visible),
    },
    'listing_contacts',
  )

  const save = async ({ contact, existingId, role, client_visible }) => {
    try {
      const { name, company, phone, email, notes } = contact
      const fields = { name, company, phone, email, notes, role: contact.role || role }
      if (editing) {
        await tx.updateContact(existingId, fields)
        await tx.updateListingContact(editing.id, { role, client_visible })
      } else if (existingId) {
        await tx.updateContact(existingId, fields)
        await tx.addListingContact(slug, { contact_id: existingId, role, client_visible })
      } else {
        await tx.addListingContact(slug, { contact: { ...fields, role }, role, client_visible })
      }
      setOpen(false)
      onChanged()
    } catch (err) {
      toast.error(errorText(err, 'Could not save contact'))
    }
  }

  return (
    <section className="max-w-7xl mx-auto px-6 sm:px-10 py-12 sm:py-16 border-t border-zinc-100" id="contacts">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-8">
        <div>
          <p className="section-subhead text-zinc-400 mb-2">04 — Contacts</p>
          <h2 className="section-heading">Contacts</h2>
          {isAdmin && (
            <p className="font-body text-zinc-500 text-sm mt-2 max-w-2xl">
              People on this deal. New people are saved to your contact list for the next deal.
            </p>
          )}
        </div>
        {isAdmin && (
          <Button variant="outline" className="rounded-none text-xs uppercase tracking-widest" onClick={() => { setEditing(null); setOpen(true) }}>
            <Plus className="h-4 w-4 mr-2" />
            Add contact
          </Button>
        )}
      </div>
      <div className="overflow-x-auto border border-zinc-200">
        <table className="w-full text-sm font-body" data-testid="contacts-table">
          <thead>
            <tr className="bg-zinc-50 text-left text-xs uppercase tracking-widest text-zinc-500">
              <SortHeader label="Role" column="role" sort={sort} onSort={toggle} />
              <SortHeader label="Name" column="name" sort={sort} onSort={toggle} />
              <SortHeader label="Phone" column="phone" sort={sort} onSort={toggle} />
              <SortHeader label="Email" column="email" sort={sort} onSort={toggle} />
              {isAdmin && <SortHeader label="Client" column="client" sort={sort} onSort={toggle} />}
              {isAdmin && <th className="px-4 py-3 w-24" />}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan={isAdmin ? 6 : 4} className="px-4 py-10 text-center text-zinc-500">No contacts yet.</td></tr>
            ) : (
              shown.map((lc) => (
                <tr key={lc.id} className="border-t border-zinc-100 align-top">
                  <td className="px-4 py-3 text-zinc-700">{lc.role || '—'}</td>
                  <td className="px-4 py-3 text-zinc-950 font-medium">{contactLabel(lc.contact)}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {lc.contact.phone ? <a className="text-sky-700 hover:underline" href={`tel:${lc.contact.phone}`}>{lc.contact.phone}</a> : '—'}
                  </td>
                  <td className="px-4 py-3">
                    {lc.contact.email ? <a className="text-sky-700 hover:underline" href={`mailto:${lc.contact.email}`}>{lc.contact.email}</a> : '—'}
                  </td>
                  {isAdmin && (
                    <td className="px-4 py-3">
                      <input type="checkbox" aria-label={`Client can see ${contactLabel(lc.contact)}`} checked={lc.client_visible} onChange={async (e) => {
                        await tx.updateListingContact(lc.id, { client_visible: e.target.checked })
                        onChanged()
                      }} />
                    </td>
                  )}
                  {isAdmin && (
                    <td className="px-4 py-3">
                      <div className="flex gap-1">
                        <Button variant="ghost" size="sm" className="h-8 px-2" aria-label="Edit" onClick={() => { setEditing(lc); setOpen(true) }}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="sm" className="h-8 px-2 text-red-600" aria-label="Remove" onClick={async () => {
                          if (!(await confirmNear(`Remove ${contactLabel(lc.contact)} from this listing? The saved contact stays.`, { confirmLabel: 'Remove' }))) return
                          await tx.removeListingContact(lc.id)
                          onChanged()
                        }}>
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
      <ContactDialog open={open} onOpenChange={setOpen} contacts={contacts} initial={editing} onSubmit={save} />
    </section>
  )
}
