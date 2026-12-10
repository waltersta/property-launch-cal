// US federal holidays on their actual dates. Same rule as backend/app/deadlines.py
// (federal_holidays), which moves day-count deadlines to the next business day.
function nthWeekday(year, month, weekday, n) {
  const first = new Date(year, month, 1)
  return 1 + ((weekday - first.getDay() + 7) % 7) + (n - 1) * 7
}

function lastWeekday(year, month, weekday) {
  const last = new Date(year, month + 1, 0)
  return last.getDate() - ((last.getDay() - weekday + 7) % 7)
}

const holidayCache = new Map()

export function federalHolidays(year) {
  if (holidayCache.has(year)) return holidayCache.get(year)
  const pad = (n) => String(n).padStart(2, '0')
  const at = (month, day) => `${year}-${pad(month + 1)}-${pad(day)}`
  const map = {
    [at(0, 1)]: 'New Year’s Day',
    [at(0, nthWeekday(year, 0, 1, 3))]: 'Martin Luther King Jr. Day',
    [at(1, nthWeekday(year, 1, 1, 3))]: 'Presidents’ Day',
    [at(4, lastWeekday(year, 4, 1))]: 'Memorial Day',
    [at(5, 19)]: 'Juneteenth',
    [at(6, 4)]: 'Independence Day',
    [at(8, nthWeekday(year, 8, 1, 1))]: 'Labor Day',
    [at(9, nthWeekday(year, 9, 1, 2))]: 'Columbus Day',
    [at(10, 11)]: 'Veterans Day',
    [at(10, nthWeekday(year, 10, 4, 4))]: 'Thanksgiving',
    [at(11, 25)]: 'Christmas Day',
  }
  holidayCache.set(year, map)
  return map
}

export function holidayName(iso) {
  if (!iso) return null
  return federalHolidays(Number(iso.slice(0, 4)))[iso] || null
}

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function buildMonthGrid(year, month) {
  const first = new Date(year, month, 1)
  const last = new Date(year, month + 1, 0)
  const startOffset = first.getDay()
  const cells = []
  for (let i = startOffset; i > 0; i--) {
    const d = new Date(year, month, 1 - i)
    cells.push({ date: d, inMonth: false })
  }
  for (let d = 1; d <= last.getDate(); d++) {
    cells.push({ date: new Date(year, month, d), inMonth: true })
  }
  while (cells.length % 7 !== 0) {
    const prev = cells[cells.length - 1].date
    const next = new Date(prev)
    next.setDate(next.getDate() + 1)
    cells.push({ date: next, inMonth: false })
  }
  return cells
}

export function isoDate(d) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function parseISO(s) {
  if (!s) return null
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** Add `n` days to an ISO date string (YYYY-MM-DD), returning a new ISO string. */
export function addDays(iso, n) {
  const d = parseISO(iso)
  if (!d) return iso
  d.setDate(d.getDate() + n)
  return isoDate(d)
}

/** Inclusive day count between two ISO dates (start <= end). */
export function dayCount(startIso, endIso) {
  const start = parseISO(startIso)
  const end = parseISO(endIso || startIso)
  if (!start || !end) return 1
  const ms = end.getTime() - start.getTime()
  return Math.max(1, Math.round(ms / 86_400_000) + 1)
}

export function formatLongDate(s) {
  const d = parseISO(s)
  if (!d) return '—'
  return d.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })
}

export function formatShortDate(s) {
  const d = parseISO(s)
  if (!d) return '—'
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/** Site-wide header path/URL for display (falls back to built-in banner). */
export function effectiveHeaderImageUrl(config) {
  const url = (config?.header_image_url || '').trim()
  return url || '/header.png'
}

/** Request a sharper Unsplash URL when the hero/header is scaled up. */
export function sharpImageUrl(url, width = 2400) {
  if (!url || typeof url !== 'string') return url
  if (!url.includes('images.unsplash.com')) return url
  try {
    const base = url.startsWith('http') ? url : `https:${url}`
    const u = new URL(base)
    if (!u.searchParams.has('w')) u.searchParams.set('w', String(width))
    if (!u.searchParams.has('q')) u.searchParams.set('q', '85')
    return u.toString()
  } catch {
    return url
  }
}

/** Parse backend ISO timestamps as UTC (naive strings are treated as UTC). */
export function parseUtcTimestamp(iso) {
  if (!iso) return null
  const s = String(iso).trim()
  if (!s) return null
  if (/[zZ]$/.test(s) || /[+-]\d{2}:\d{2}$/.test(s)) {
    const d = new Date(s)
    return Number.isNaN(d.getTime()) ? null : d
  }
  const d = new Date(`${s}Z`)
  return Number.isNaN(d.getTime()) ? null : d
}

/** Latest `updated_at` across events, notes, and optional config stamp. */
export function scheduleLastModified(events, notes, configUpdatedAt = null) {
  let latest = null
  const consider = (iso) => {
    const d = parseUtcTimestamp(iso)
    if (!d) return
    if (!latest || d > latest) latest = d
  }
  for (const e of events || []) consider(e.updated_at)
  for (const n of notes || []) consider(n.updated_at)
  consider(configUpdatedAt)
  return latest
}

/** New start/end dates when dropping an event onto `targetIso`. */
export function rescheduleDatesForDrop(event, targetIso) {
  if (!event?.date || !targetIso) return null
  const wasMultiDay = Boolean(event.end_date && event.end_date !== event.date)
  if (!wasMultiDay) return { date: targetIso }
  const span = dayCount(event.date, event.end_date)
  return {
    date: targetIso,
    end_date: addDays(targetIso, span - 1),
  }
}

export function formatDateTime(date, timeZone) {
  const d = date instanceof Date ? date : parseUtcTimestamp(date)
  if (!d || Number.isNaN(d.getTime())) return ''
  const opts = timeZone ? { timeZone } : {}
  const datePart = d.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    ...opts,
  })
  const timePart = d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    ...opts,
  })
  return `${datePart} at ${timePart}`
}

export function eventsOnDate(events, isoStr) {
  return events.filter((e) => {
    if (e.status === 'awaiting_pick') {
      return (e.date_options || []).includes(isoStr)
    }
    if (!e.date) return false
    const start = e.date
    const end = e.end_date || e.date
    return isoStr >= start && isoStr <= end
  })
}

/** Events that touch a calendar month (for per-month legend). */
export function eventsInCalendarMonth(events, year, month) {
  const m = String(month + 1).padStart(2, '0')
  const monthStart = `${year}-${m}-01`
  const lastDay = new Date(year, month + 1, 0).getDate()
  const monthEnd = `${year}-${m}-${String(lastDay).padStart(2, '0')}`

  return events.filter((e) => {
    if (e.status === 'awaiting_pick') {
      return (e.date_options || []).some((d) => d >= monthStart && d <= monthEnd)
    }
    if (!e.date) return false
    const end = e.end_date || e.date
    return e.date <= monthEnd && end >= monthStart
  })
}

export function categoryLabel(cat) {
  const map = {
    keys: 'Keys',
    inspection: 'Inspection',
    staging: 'Staging',
    photo: 'Photo',
    listing: 'Listing',
    marketing: 'Marketing',
    showing: 'Showing',
    deadline: 'Deadline',
    general: 'General',
  }
  return map[cat] || cat
}

export function categoryColor(cat) {
  const map = {
    inspection: 'bg-sky-100 text-sky-900',
    staging: 'bg-violet-100 text-violet-900',
    photo: 'bg-amber-100 text-amber-900',
    listing: 'bg-emerald-100 text-emerald-900',
    keys: 'bg-yellow-100 text-yellow-900',
    marketing: 'bg-rose-100 text-rose-900',
    showing: 'bg-cyan-100 text-cyan-900',
    deadline: 'bg-orange-100 text-orange-900',
    general: 'bg-zinc-100 text-zinc-800',
  }
  return map[cat] || map.general
}

const AGENT_NAME = 'Walter'

/** User-facing event name (calendar chips, timeline headings). */
export function eventDisplayName(event) {
  const title = (event.title || '').trim()
  if (title.includes('—')) {
    return title.split('—').pop().trim()
  }
  if (event.category === 'keys' || /key handover/i.test(title)) return 'Key Handover'
  if (event.category === 'staging') return 'Staging'
  if (event.category === 'listing' || /listing goes live/i.test(title)) return 'Listing Live'
  return title
}

/** @deprecated alias */
export function calendarEventShortName(event) {
  return eventDisplayName(event)
}

export function isTwoPartyKeyEvent(event) {
  return event.category === 'keys' || /key handover/i.test(event.title || '')
}

export function timelineEventTitle(event) {
  return eventDisplayName(event)
}

export { AGENT_NAME }
