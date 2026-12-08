import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import api from '@/lib/scheduleApi'
import { calendarHeading, monthName } from '@/lib/calendarMonths'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'

const MONTHS = Array.from({ length: 12 }, (_, i) => i)

function yearOptions(...years) {
  const now = new Date().getFullYear()
  const set = new Set([now - 1, now, now + 1, now + 2, ...years.filter(Boolean)])
  return [...set].sort((a, b) => a - b)
}

const selectClass =
  'h-9 rounded-none border border-zinc-300 bg-white px-2 text-sm font-body focus:outline-none focus:ring-1 focus:ring-zinc-400'

function MonthYearPicker({ id, label, month, year, years, onMonth, onYear }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs uppercase tracking-widest text-zinc-500">
        {label}
      </Label>
      <div className="flex gap-2">
        <select id={id} className={selectClass} value={month} onChange={(e) => onMonth(Number(e.target.value))}>
          {MONTHS.map((m) => (
            <option key={m} value={m}>
              {monthName(m)}
            </option>
          ))}
        </select>
        <select
          aria-label={`${label} year`}
          className={selectClass}
          value={year}
          onChange={(e) => onYear(Number(e.target.value))}
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}

export default function CalendarMonthsPanel({ propertySlug, config, autoMonths, onSaved }) {
  const [auto, setAuto] = useState(true)
  const [startMonth, setStartMonth] = useState(0)
  const [startYear, setStartYear] = useState(new Date().getFullYear())
  const [endMonth, setEndMonth] = useState(1)
  const [endYear, setEndYear] = useState(new Date().getFullYear())
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!config) return
    const isAuto = config.calendar_auto !== false
    setAuto(isAuto)
    if (isAuto && autoMonths?.length) {
      const first = autoMonths[0]
      const last = autoMonths[autoMonths.length - 1]
      setStartMonth(first.month)
      setStartYear(first.year)
      setEndMonth(last.month)
      setEndYear(last.year)
    } else {
      setStartMonth(config.calendar_month_start ?? 0)
      setStartYear(config.calendar_year || new Date().getFullYear())
      setEndMonth(config.calendar_month_end ?? 0)
      setEndYear(config.calendar_end_year || config.calendar_year || new Date().getFullYear())
    }
    // autoMonths changes with every event edit; only reset when config changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config])

  const years = useMemo(() => yearOptions(startYear, endYear), [startYear, endYear])
  const endBeforeStart = endYear * 12 + endMonth < startYear * 12 + startMonth

  const save = async () => {
    if (!propertySlug) return
    if (!auto && endBeforeStart) {
      toast.error('The last month is before the first month')
      return
    }
    setSaving(true)
    try {
      await api.updateConfig(
        propertySlug,
        auto
          ? { calendar_auto: true }
          : {
              calendar_auto: false,
              calendar_year: startYear,
              calendar_month_start: startMonth,
              calendar_end_year: endYear,
              calendar_month_end: endMonth,
            },
      )
      toast.success('Calendar months saved')
      onSaved?.()
    } catch {
      toast.error('Could not save calendar months')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="bg-white border border-zinc-200 p-4 space-y-3 mb-6" data-testid="calendar-months-panel">
      <p className="text-xs uppercase tracking-widest text-zinc-500 font-medium">Calendar months</p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant={auto ? 'default' : 'outline'}
          size="sm"
          className="rounded-none text-xs uppercase tracking-widest"
          onClick={() => setAuto(true)}
        >
          Automatic
        </Button>
        <Button
          type="button"
          variant={!auto ? 'default' : 'outline'}
          size="sm"
          className="rounded-none text-xs uppercase tracking-widest"
          onClick={() => setAuto(false)}
        >
          Custom
        </Button>
      </div>
      {auto ? (
        <p className="text-sm text-zinc-600 font-body leading-snug">
          Shows the months with events, from this month on. Now showing:{' '}
          <strong>{calendarHeading(autoMonths || [])}</strong>.
        </p>
      ) : (
        <div className="flex flex-wrap gap-6">
          <MonthYearPicker
            id="cal-start"
            label="First month"
            month={startMonth}
            year={startYear}
            years={years}
            onMonth={setStartMonth}
            onYear={setStartYear}
          />
          <MonthYearPicker
            id="cal-end"
            label="Last month"
            month={endMonth}
            year={endYear}
            years={years}
            onMonth={setEndMonth}
            onYear={setEndYear}
          />
        </div>
      )}
      {!auto && endBeforeStart && (
        <p className="text-sm text-red-600 font-body">The last month is before the first month.</p>
      )}
      <Button
        variant="outline"
        size="sm"
        className="rounded-none text-xs uppercase tracking-widest"
        disabled={saving || (!auto && endBeforeStart)}
        onClick={save}
      >
        {saving ? 'Saving…' : 'Save calendar months'}
      </Button>
    </div>
  )
}
