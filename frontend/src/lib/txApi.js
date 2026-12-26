// Transaction-management API calls (contacts, deadlines, inbox, contract, dashboard, jobs).
import axios from 'axios'
import { API, ADMIN_KEY } from '@/lib/scheduleApi'
import { clientHeaders } from '@/lib/clientAuth'

function adminHeaders() {
  const t = localStorage.getItem(ADMIN_KEY)
  return t ? { 'X-Admin-Token': t } : {}
}

const p = (slug) => (slug ? { property: slug } : {})
const access = (slug) => ({ ...clientHeaders(slug), ...adminHeaders() })
const data = (r) => r.data

async function download(url, params, fallbackName) {
  const r = await axios.get(url, { params, headers: adminHeaders(), responseType: 'blob' })
  const cd = r.headers['content-disposition'] || ''
  const m = /filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i.exec(cd)
  const name = m ? decodeURIComponent(m[1] || m[2]) : fallbackName
  const href = URL.createObjectURL(r.data)
  const a = document.createElement('a')
  a.href = href
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(href), 60000)
}

async function openBlob(url, params) {
  const tab = window.open('', '_blank')
  try {
    const r = await axios.get(url, { params, headers: adminHeaders(), responseType: 'blob' })
    const href = URL.createObjectURL(r.data)
    if (tab) tab.location.href = href
    else window.location.href = href
    setTimeout(() => URL.revokeObjectURL(href), 60000)
  } catch (err) {
    tab?.close()
    throw err
  }
}

export const errorText = (err, fallback) => err?.response?.data?.detail || fallback

const tx = {
  // contacts (vendor list)
  listContacts: () => axios.get(`${API}/contacts`, { headers: adminHeaders() }).then(data),
  createContact: (c) => axios.post(`${API}/contacts`, c, { headers: adminHeaders() }).then(data),
  updateContact: (id, c) => axios.put(`${API}/contacts/${id}`, c, { headers: adminHeaders() }).then(data),
  deleteContact: (id) => axios.delete(`${API}/contacts/${id}`, { headers: adminHeaders() }).then(data),

  // contacts on a listing
  listListingContacts: (slug) =>
    axios.get(`${API}/listing-contacts`, { params: p(slug), headers: access(slug) }).then(data),
  addListingContact: (slug, body) =>
    axios.post(`${API}/listing-contacts`, body, { params: p(slug), headers: adminHeaders() }).then(data),
  updateListingContact: (id, body) =>
    axios.put(`${API}/listing-contacts/${id}`, body, { headers: adminHeaders() }).then(data),
  removeListingContact: (id) => axios.delete(`${API}/listing-contacts/${id}`, { headers: adminHeaders() }).then(data),

  // deadlines
  listDeadlines: (slug) => axios.get(`${API}/deadlines`, { params: p(slug), headers: access(slug) }).then(data),
  createDeadline: (slug, body) =>
    axios.post(`${API}/deadlines`, body, { params: p(slug), headers: adminHeaders() }).then(data),
  addStarterDeadlines: (slug) =>
    axios.post(`${API}/deadlines/starter`, null, { params: p(slug), headers: adminHeaders() }).then(data),
  updateDeadline: (id, body) => axios.put(`${API}/deadlines/${id}`, body, { headers: adminHeaders() }).then(data),
  deleteDeadline: (id) => axios.delete(`${API}/deadlines/${id}`, { headers: adminHeaders() }).then(data),

  // contract
  parseContract: (slug, file) => {
    const form = new FormData()
    form.append('file', file)
    return axios
      .post(`${API}/contracts/parse`, form, { params: p(slug), headers: adminHeaders(), timeout: 330000 })
      .then(data)
  },
  lastContract: (slug) => axios.get(`${API}/contracts/last`, { params: p(slug), headers: adminHeaders() }).then(data),
  applyContract: (slug, body) =>
    axios.post(`${API}/contracts/apply`, body, { params: p(slug), headers: adminHeaders() }).then(data),

  // offers (compare offers on a listing)
  listOffers: (slug) => axios.get(`${API}/offers`, { params: p(slug), headers: adminHeaders() }).then(data),
  uploadOffers: (slug, files) => {
    const form = new FormData()
    for (const f of files) form.append('files', f)
    return axios.post(`${API}/offers`, form, { params: p(slug), headers: adminHeaders() }).then(data)
  },
  updateOffer: (id, body) => axios.put(`${API}/offers/${id}`, body, { headers: adminHeaders() }).then(data),
  readOffer: (id) => axios.post(`${API}/offers/${id}/read`, {}, { headers: adminHeaders() }).then(data),
  deleteOffer: (id) => axios.delete(`${API}/offers/${id}`, { headers: adminHeaders() }).then(data),
  openOfferFile: (id) => openBlob(`${API}/offers/${id}/file`, {}),
  acceptOffer: (id, { acceptance_date, contract }) => {
    const form = new FormData()
    form.append('acceptance_date', acceptance_date || '')
    if (contract) form.append('contract', contract)
    return axios.post(`${API}/offers/${id}/accept`, form, { headers: adminHeaders(), timeout: 330000 }).then(data)
  },
  unacceptOffer: (id) => axios.post(`${API}/offers/${id}/unaccept`, {}, { headers: adminHeaders() }).then(data),
  inboxToOffer: (id) => axios.post(`${API}/inbox/${id}/offer`, {}, { headers: adminHeaders() }).then(data),
  intakeToOffer: (id, target) => axios.post(`${API}/intakes/${id}/offer`, { target }, { headers: adminHeaders() }).then(data),

  // documents extras
  requestDocument: (id, body) =>
    axios.post(`${API}/documents/${id}/request`, body, { headers: adminHeaders() }).then(data),
  getStarterLists: () => axios.get(`${API}/documents/starter-lists`, { headers: adminHeaders() }).then(data),
  addStarterItem: (dealType, item) =>
    axios.post(`${API}/documents/starter-lists/${dealType}/items`, item, { headers: adminHeaders() }).then(data),
  saveStarterList: (dealType, items) =>
    axios.put(`${API}/documents/starter-lists/${dealType}`, items, { headers: adminHeaders() }).then(data),

  // new transactions by email
  listIntakes: () => axios.get(`${API}/intakes`, { headers: adminHeaders() }).then(data),
  openIntakeFile: (id) => openBlob(`${API}/intakes/${id}/file`, {}),
  listIntakeSenders: () => axios.get(`${API}/intakes/senders`, { headers: adminHeaders() }).then(data),
  saveIntakeSenders: (senders) => axios.put(`${API}/intakes/senders`, { senders }, { headers: adminHeaders() }).then(data),
  trustIntakeSender: (id) => axios.post(`${API}/intakes/${id}/trust`, {}, { headers: adminHeaders() }).then(data),
  readIntake: (id) => axios.post(`${API}/intakes/${id}/read`, {}, { headers: adminHeaders() }).then(data),
  dismissIntake: (id) => axios.post(`${API}/intakes/${id}/dismiss`, {}, { headers: adminHeaders() }).then(data),
  createFromIntake: (id, body) => axios.post(`${API}/intakes/${id}/create`, body, { headers: adminHeaders() }).then(data),

  // inbox
  listInbox: (slug) => axios.get(`${API}/inbox`, { params: p(slug), headers: adminHeaders() }).then(data),
  listUnmatched: () => axios.get(`${API}/inbox/unmatched`, { headers: adminHeaders() }).then(data),
  openInboxFile: (id) => openBlob(`${API}/inbox/${id}/file`, {}),
  fileInboxItem: (id, body) => axios.post(`${API}/inbox/${id}/file`, body, { headers: adminHeaders() }).then(data),
  undoInboxItem: (id) => axios.post(`${API}/inbox/${id}/undo`, {}, { headers: adminHeaders() }).then(data),
  confirmInboxItem: (id) => axios.post(`${API}/inbox/${id}/ok`, {}, { headers: adminHeaders() }).then(data),
  deleteInboxItem: (id) => axios.delete(`${API}/inbox/${id}`, { headers: adminHeaders() }).then(data),

  // history, dashboard, export
  listActivity: (slug) => axios.get(`${API}/activity`, { params: p(slug), headers: adminHeaders() }).then(data),
  dashboard: () => axios.get(`${API}/dashboard`, { headers: adminHeaders() }).then(data),
  allCalendar: () => axios.get(`${API}/calendar/all`, { headers: adminHeaders() }).then(data),
  exportClosingFile: (slug) => download(`${API}/export`, p(slug), `${slug}-closing-file.zip`),

  // jobs
  remindersPreview: () => axios.get(`${API}/admin/reminders/preview`, { headers: adminHeaders() }).then(data),
  remindersSend: () => axios.post(`${API}/admin/reminders/send`, null, { headers: adminHeaders() }).then(data),
  backupStatus: () => axios.get(`${API}/admin/backup/status`, { headers: adminHeaders() }).then(data),
  backupRun: () =>
    axios.post(`${API}/admin/backup/run`, null, { headers: adminHeaders(), timeout: 600000 }).then(data),
  backupDownload: () => download(`${API}/admin/backup/download`, {}, 'property-launch-cal-backup.zip'),
}

export default tx

export function todayIso() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

export function shortDate(iso, withWeekday = false) {
  if (!iso) return '—'
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-US', {
    ...(withWeekday ? { weekday: 'short' } : {}),
    month: 'short',
    day: 'numeric',
  })
}

export function daysUntil(iso) {
  if (!iso) return null
  const a = new Date(`${todayIso()}T12:00:00`)
  const b = new Date(`${iso.slice(0, 10)}T12:00:00`)
  return Math.round((b - a) / 86400000)
}

export function contactLabel(c) {
  if (!c) return ''
  return [c.name, c.company].filter(Boolean).join(' · ')
}

export const CONTACT_ROLES = [
  'Buyer',
  'Seller',
  'Buyer’s agent',
  'Listing agent',
  'Transaction coordinator',
  'Escrow officer',
  'Title officer',
  'Lender',
  'Appraiser',
  'Home inspector',
  'Pest inspector',
  'Roof inspector',
  'Well inspector',
  'Septic inspector',
  'Stager',
  'Photographer',
  'Handyman',
]
