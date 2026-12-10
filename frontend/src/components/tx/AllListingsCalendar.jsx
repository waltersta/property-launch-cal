import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { DOW, MONTHS, buildMonthGrid, eventsOnDate, holidayName, isoDate } from '@/lib/scheduleUtils'
import { todayIso } from '@/lib/txApi'
import { Button } from '@/components/ui/button'

// One color per listing, in listing order.
const PALETTE = [
  'bg-sky-100 border-sky-300 text-sky-950',
  'bg-amber-100 border-amber-300 text-amber-950',
  'bg-emerald-100 border-emerald-300 text-emerald-950',
  'bg-rose-100 border-rose-300 text-rose-950',
  'bg-violet-100 border-violet-300 text-violet-950',
  'bg-lime-100 border-lime-300 text-lime-950',
  'bg-orange-100 border-orange-300 text-orange-950',
  'bg-teal-100 border-teal-300 text-teal-950',
  'bg-fuchsia-100 border-fuchsia-300 text-fuchsia-950',
  'bg-zinc-200 border-zinc-400 text-zinc-950',
]

function timeLabel(t) {
  if (!t) return ''
  const [h, m] = t.split(':').map(Number)
  if (Number.isNaN(h)) return t
  const ap = h < 12 ? 'a' : 'p'
  const h12 = h % 12 || 12
  return m ? `${h12}:${String(m).padStart(2, '0')}${ap}` : `${h12}${ap}`
}

function sortKey(e) {
  return `${e.time || '99:99'} ${e.title}`
}

function Month({ year, month, events, colorOf, onOpen, today }) {
  const cells = buildMonthGrid(year, month)
  return (
    <div>
      <h3 className="font-sans text-lg font-medium tracking-tight mb-2">
        {MONTHS[month]} {year}
      </h3>
      <div className="grid grid-cols-7 gap-px bg-zinc-200 border border-zinc-200">
        {DOW.map((d) => (
          <div key={d} className="bg-zinc-50 px-1 py-1.5 text-center text-[0.6rem] font-semibold uppercase tracking-widest text-zinc-500">
            {d}
          </div>
        ))}
        {cells.map(({ date, inMonth }) => {
          const iso = isoDate(date)
          const holiday = inMonth ? holidayName(iso) : null
          const dayEvents = inMonth ? eventsOnDate(events, iso).sort((a, b) => sortKey(a).localeCompare(sortKey(b))) : []
          return (
            <div key={iso + inMonth} className={`min-h-[92px] p-1 ${inMonth ? 'bg-white' : 'bg-zinc-50'}`}>
              <div className={`text-xs ${inMonth ? 'text-zinc-900' : 'text-zinc-300'} ${iso === today && inMonth ? 'font-bold underline' : ''}`}>
                {date.getDate()}
              </div>
              {holiday && <div className="text-[0.6rem] uppercase tracking-wide text-orange-700 leading-tight">{holiday}</div>}
              <div className="mt-0.5 space-y-0.5">
                {dayEvents.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => onOpen(e.property_slug, e.id)}
                    title={`${e.property_name}: ${e.title}${e.time ? ` at ${timeLabel(e.time)}` : ''}${e.status === 'awaiting_pick' ? ' (date not chosen yet)' : ''}`}
                    className={`block w-full text-left border px-1 py-0.5 text-[0.68rem] leading-tight truncate hover:brightness-95 ${colorOf(e.property_slug)} ${e.completed ? 'line-through opacity-60' : ''}`}
                  >
                    {e.status === 'awaiting_pick' && '? '}
                    {e.time && <span className="font-medium">{timeLabel(e.time)} </span>}
                    {e.title}
                  </button>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// Every active listing's events on one calendar. Click an event to open its listing.
export default function AllListingsCalendar({ data, onOpen }) {
  const today = todayIso()
  const [offset, setOffset] = useState(0)
  const listings = data?.listings || []
  const events = data?.events || []

  const colorOf = useMemo(() => {
    const map = Object.fromEntries(listings.map((l, i) => [l.slug, PALETTE[i % PALETTE.length]]))
    return (slug) => map[slug] || PALETTE[PALETTE.length - 1]
  }, [listings])

  const base = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 + offset, 1)
  const months = [0, 1].map((i) => {
    const d = new Date(base.getFullYear(), base.getMonth() + i, 1)
    return { year: d.getFullYear(), month: d.getMonth() }
  })

  return (
    <div data-testid="all-calendar">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex flex-wrap gap-2">
          {listings.length === 0 ? (
            <span className="text-sm text-zinc-500 font-body">No active listings.</span>
          ) : (
            listings.map((l) => (
              <button key={l.slug} type="button" onClick={() => onOpen(l.slug)} className={`border px-2 py-0.5 text-xs font-body ${colorOf(l.slug)}`}>
                {l.name}
              </button>
            ))
          )}
        </div>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="sm" className="rounded-none h-8 px-2" aria-label="Earlier months" onClick={() => setOffset((o) => o - 1)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" className="rounded-none h-8 text-xs" onClick={() => setOffset(0)} disabled={offset === 0}>
            This month
          </Button>
          <Button variant="outline" size="sm" className="rounded-none h-8 px-2" aria-label="Later months" onClick={() => setOffset((o) => o + 1)}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-8">
        {months.map((m) => (
          <Month key={`${m.year}-${m.month}`} {...m} events={events} colorOf={colorOf} onOpen={onOpen} today={today} />
        ))}
      </div>
    </div>
  )
}
