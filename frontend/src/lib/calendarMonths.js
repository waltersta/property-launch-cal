// Months are 0-indexed (0 = January), matching JS Date.

const MAX_MONTHS = 12

function monthIndex(year, month) {
  return year * 12 + month
}

function fromIndex(idx) {
  return { year: Math.floor(idx / 12), month: idx % 12 }
}

function isoToIndex(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return null
  const year = Number(iso.slice(0, 4))
  const month = Number(iso.slice(5, 7)) - 1
  return monthIndex(year, month)
}

function rangeList(startIdx, endIdx) {
  const end = Math.min(endIdx, startIdx + MAX_MONTHS - 1)
  const months = []
  for (let i = startIdx; i <= end; i++) months.push(fromIndex(i))
  return months
}

function eventMonthIndexes(events) {
  const out = []
  for (const e of events || []) {
    if (e.status === 'awaiting_pick') {
      for (const d of e.date_options || []) {
        const idx = isoToIndex(d)
        if (idx !== null) out.push(idx)
      }
      continue
    }
    const start = isoToIndex(e.date)
    if (start !== null) out.push(start)
    const end = isoToIndex(e.end_date)
    if (end !== null) out.push(end)
  }
  return out
}

/**
 * Auto: the months the events fall in. While the schedule is not over,
 * the current month is included. Always at least two months.
 * Custom: the saved first and last month (may cross a year).
 */
export function computeCalendarMonths(config, events, today = new Date()) {
  if (!config) return []
  const todayIdx = monthIndex(today.getFullYear(), today.getMonth())

  if (config.calendar_auto === false) {
    const startYear = config.calendar_year || today.getFullYear()
    const endYear = config.calendar_end_year || startYear
    const startIdx = monthIndex(startYear, config.calendar_month_start ?? 0)
    const endIdx = monthIndex(endYear, config.calendar_month_end ?? config.calendar_month_start ?? 0)
    return rangeList(startIdx, Math.max(startIdx, endIdx))
  }

  const idxs = eventMonthIndexes(events)
  if (idxs.length === 0) return rangeList(todayIdx, todayIdx + 1)

  let startIdx = Math.min(...idxs)
  let endIdx = Math.max(...idxs)
  if (endIdx >= todayIdx) startIdx = Math.min(startIdx, todayIdx)
  if (endIdx === startIdx) endIdx = startIdx + 1
  return rangeList(startIdx, endIdx)
}

export function monthName(month) {
  return new Date(2000, month, 1).toLocaleString('en-US', { month: 'long' })
}

export function calendarHeading(months) {
  if (!months.length) return 'Schedule'
  const first = months[0]
  const last = months[months.length - 1]
  if (months.length === 1) return `${monthName(first.month)} ${first.year}`
  const joiner = months.length === 2 ? ' & ' : ' – '
  if (first.year === last.year) {
    return `${monthName(first.month)}${joiner}${monthName(last.month)} ${first.year}`
  }
  return `${monthName(first.month)} ${first.year}${joiner}${monthName(last.month)} ${last.year}`
}
