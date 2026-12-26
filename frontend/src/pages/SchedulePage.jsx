import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ChevronDown, Download, LayoutDashboard, Link2, Mail, MousePointer2, MousePointerClick, MoveRight, Plus, Upload } from 'lucide-react'
import { toast, Toaster } from 'sonner'
import api, { ADMIN_KEY, effectiveSortDate } from '@/lib/scheduleApi'
import { eventsToIcs, downloadIcs, slugify } from '@/lib/ics'
import { displayPickOwner } from '@/lib/responsibilityColors'
import { normalizeListingParties } from '@/lib/listingParties'
import { useCalendarDrag } from '@/lib/useCalendarDrag'
import {
  eventDisplayName,
  formatDateTime,
  formatLongDate,
  rescheduleDatesForDrop,
  effectiveHeaderImageUrl,
  scheduleLastModified,
  sharpImageUrl,
} from '@/lib/scheduleUtils'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import CalendarStack from '@/components/schedule/CalendarStack'
import Timeline from '@/components/schedule/Timeline'
import EventDialog from '@/components/schedule/EventDialog'
import PickDateDialog from '@/components/schedule/PickDateDialog'
import AdminUnlockDialog from '@/components/schedule/AdminUnlockDialog'
import ClientShareUnlockDialog from '@/components/schedule/ClientShareUnlockDialog'
import HeroPhotoButton from '@/components/schedule/HeroPhotoButton'
import { DEAL_SORTS, dealSortNote, saveDealSort, savedDealSort, sortDeals } from '@/lib/dealSort'
import ListingAdminPanel from '@/components/schedule/ListingAdminPanel'
import ListingSettingsPanel from '@/components/schedule/ListingSettingsPanel'
import CalendarMonthsPanel from '@/components/schedule/CalendarMonthsPanel'
import { calendarHeading, computeCalendarMonths } from '@/lib/calendarMonths'
import { eventPresetsFromConfig, categoryPresetsFromConfig } from '@/lib/eventPresets'
import { computeMilestone, milestoneHeroSuffix } from '@/lib/milestone'
import NotesSection from '@/components/schedule/NotesSection'
import DocumentsSection from '@/components/schedule/DocumentsSection'
import DeadlinesSection from '@/components/tx/DeadlinesSection'
import OffersSection from '@/components/tx/OffersSection'
import ContactsSection from '@/components/tx/ContactsSection'
import HistoryPanel from '@/components/tx/HistoryPanel'
import tx, { errorText } from '@/lib/txApi'
import PickNotifications from '@/components/schedule/PickNotifications'
import { getClientToken } from '@/lib/clientAuth'
import { composeScheduleEmail } from '@/lib/scheduleEmail'
import { buildScheduleShareUrl } from '@/lib/shareUrls'
import { getAgentProfile, setAgentProfile } from '@/lib/agentAuth'
import OnboardingDialog from '@/components/schedule/OnboardingDialog'
import OwnerSetupDialog from '@/components/schedule/OwnerSetupDialog'
import BuiltInBanner from '@/components/schedule/BuiltInBanner'
import TimelineImportDialog from '@/components/schedule/TimelineImportDialog'
import { confirmNear } from '../lib/confirmNear'

export default function SchedulePage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const isShare = searchParams.get('view') === 'share'
  const propertyParam = searchParams.get('property')

  const [config, setConfig] = useState(null)
  const [events, setEvents] = useState([])
  const [notes, setNotes] = useState([])
  const [documents, setDocuments] = useState([])
  const [deadlines, setDeadlines] = useState([])
  const [listingContacts, setListingContacts] = useState([])
  const [contacts, setContacts] = useState([])
  const [inbox, setInbox] = useState(null)
  const [loading, setLoading] = useState(true)
  const [clientReady, setClientReady] = useState(false)
  const [isAdmin, setIsAdmin] = useState(() => Boolean(localStorage.getItem(ADMIN_KEY)))
  const [adminMode, setAdminMode] = useState(false)
  const [unlockOpen, setUnlockOpen] = useState(false)
  const [eventDialogOpen, setEventDialogOpen] = useState(false)
  const [editingEvent, setEditingEvent] = useState(null)
  const [newEventDate, setNewEventDate] = useState(null)
  const [pickEvent, setPickEvent] = useState(null)
  const [pickOpen, setPickOpen] = useState(false)
  const [loadError, setLoadError] = useState(null)
  const [headerImgFailed, setHeaderImgFailed] = useState(false)
  const [dealCalendars, setDealCalendars] = useState([])
  const [dealsLoading, setDealsLoading] = useState(false)
  const [showDealMenu, setShowDealMenu] = useState(false)
  const [dealSort, setDealSort] = useState(savedDealSort)
  const sortedDeals = useMemo(() => sortDeals(dealCalendars, dealSort), [dealCalendars, dealSort])
  const dealMenuRef = useRef(null)

  // Close the listing menu on a click outside it, or Esc.
  useEffect(() => {
    if (!showDealMenu) return undefined
    const onDown = (e) => {
      if (dealMenuRef.current && !dealMenuRef.current.contains(e.target)) setShowDealMenu(false)
    }
    const onKey = (e) => e.key === 'Escape' && setShowDealMenu(false)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [showDealMenu])
  const [agentProfile, setAgentProfileState] = useState(() => getAgentProfile())
  const [onboardingOpen, setOnboardingOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)

  const loadListingData = useCallback(async (slug) => {
    const admin = Boolean(localStorage.getItem(ADMIN_KEY))
    const [evs, nts, docs, dls, lcs, cts, ibx] = await Promise.all([
      api.list(slug),
      api.listNotes(slug),
      api.listDocuments(slug).catch(() => []),
      tx.listDeadlines(slug).catch(() => []),
      tx.listListingContacts(slug).catch(() => []),
      admin ? tx.listContacts().catch(() => []) : [],
      admin ? tx.listInbox(slug).catch(() => null) : null,
    ])
    setEvents(evs)
    setNotes(nts)
    setDocuments(docs)
    setDeadlines(dls)
    setListingContacts(lcs)
    setContacts(cts)
    setInbox(ibx)
  }, [])

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      const cfg = await api.getConfig(propertyParam || undefined)
      setConfig(cfg)
      const slug = cfg.property_slug
      const needsClient = isShare && cfg.client_auth_required
      const hasClient = Boolean(getClientToken(slug))
      if (needsClient && !hasClient) {
        setClientReady(false)
        setEvents([])
        setNotes([])
        setDocuments([])
        setDeadlines([])
        setListingContacts([])
        return
      }
      setClientReady(true)
      await loadListingData(slug)
    } catch (err) {
      if (err.response?.status === 404) {
        setLoadError('not_found')
      } else if (err.response?.status === 401) {
        setClientReady(false)
      } else {
        toast.error('Could not load schedule')
      }
    } finally {
      setLoading(false)
    }
  }, [propertyParam, isShare, loadListingData])

  useEffect(() => {
    setLoading(true)
    load()
  }, [load])

  useEffect(() => {
    if (searchParams.get('admin') === '1' && localStorage.getItem(ADMIN_KEY)) {
      setIsAdmin(true)
      setAdminMode(true)
    }
  }, [searchParams])

  const refreshAgentProfile = useCallback(async () => {
    if (!localStorage.getItem(ADMIN_KEY)) return
    try {
      const me = await api.getAgentMe()
      const profile = {
        is_super_admin: Boolean(me.is_super_admin),
        agent: me.agent || null,
        onboarding_required: Boolean(me.agent && !me.agent.is_super_admin && !me.agent.onboarding_completed),
      }
      setAgentProfile(profile)
      setAgentProfileState(profile)
    } catch {
      setAgentProfileState(null)
    }
  }, [])

  useEffect(() => {
    if (isAdmin) refreshAgentProfile()
  }, [isAdmin, refreshAgentProfile])

  useEffect(() => {
    if (adminMode && agentProfile?.onboarding_required) {
      setOnboardingOpen(true)
    }
  }, [adminMode, agentProfile?.onboarding_required])

  const isSuperAdmin = Boolean(agentProfile?.is_super_admin)

  // First-time setup: the owner of a new copy enters their name and email.
  const [ownerSetupLater, setOwnerSetupLater] = useState(() => sessionStorage.getItem('owner_setup_later') === '1')
  const ownerSetupOpen = Boolean(adminMode && isSuperAdmin && config && !config.owner_name && !ownerSetupLater)

  useEffect(() => {
    if (!config?.property_slug || loadError) return
    if (isShare && propertyParam !== config.property_slug) {
      const next = new URLSearchParams(searchParams)
      next.set('property', config.property_slug)
      setSearchParams(next, { replace: true })
    }
  }, [config, isShare, propertyParam, loadError, searchParams, setSearchParams])

  useEffect(() => {
    if (config?.property_name) {
      document.title = `${config.property_name} · ${config.schedule_type_label || 'Transaction schedule'}`
    }
  }, [config?.property_name])

  useEffect(() => {
    setHeaderImgFailed(false)
  }, [config?.property_slug, config?.header_image_url])

  useEffect(() => {
    if (adminMode && !isAdmin) {
      setUnlockOpen(true)
    }
  }, [adminMode, isAdmin])

  const loadDealCalendars = useCallback(async () => {
    if (!isAdmin || isShare) return
    setDealsLoading(true)
    try {
      const rows = await api.listProperties()
      setDealCalendars(rows || [])
    } catch {
      toast.error('Could not load deal calendars')
    } finally {
      setDealsLoading(false)
    }
  }, [isAdmin, isShare])

  useEffect(() => {
    if (!isAdmin || isShare) return
    loadDealCalendars()
  }, [isAdmin, isShare, loadDealCalendars])

  const tzid = config?.tzid || 'America/Los_Angeles'

  const stats = useMemo(() => {
    const confirmed = events.filter((e) => e.status === 'confirmed' || e.status === 'picked').length
    const awaiting = events.filter((e) => e.status === 'awaiting_pick').length
    return { total: events.length, confirmed, awaiting }
  }, [events])

  const nextEvent = useMemo(() => {
    const upcoming = [...events]
      .filter((e) => e.status !== 'awaiting_pick' && e.date)
      .sort((a, b) => effectiveSortDate(a).localeCompare(effectiveSortDate(b)))
    const today = new Date().toISOString().slice(0, 10)
    return upcoming.find((e) => e.date >= today) || upcoming[0]
  }, [events])

  const calendarMonths = useMemo(() => computeCalendarMonths(config, events), [config, events])

  const calendarRangeTitle = useMemo(() => calendarHeading(calendarMonths), [calendarMonths])

  const lastModifiedAt = useMemo(
    () => scheduleLastModified(events, notes, config?.updated_at),
    [events, notes, config?.updated_at],
  )

  const listingParties = useMemo(
    () => normalizeListingParties(config?.listing_parties),
    [config?.listing_parties],
  )

  const eventTitleOptions = useMemo(() => eventPresetsFromConfig(config), [config])
  const categoryOptions = useMemo(() => categoryPresetsFromConfig(config), [config])

  const milestone = useMemo(
    () => computeMilestone(config?.deal_type, events),
    [config?.deal_type, events],
  )

  const handleAdminSuccess = async (token) => {
    localStorage.setItem(ADMIN_KEY, token)
    setIsAdmin(true)
    setUnlockOpen(false)
    toast.success('Admin unlocked')
    await refreshAgentProfile()
  }

  const handleOnboardingComplete = async () => {
    try {
      await api.completeOnboarding()
      const next = {
        ...agentProfile,
        onboarding_required: false,
        agent: agentProfile?.agent
          ? { ...agentProfile.agent, onboarding_completed: true }
          : null,
      }
      setAgentProfile(next)
      setAgentProfileState(next)
      setOnboardingOpen(false)
    } catch {
      toast.error('Could not save onboarding status')
    }
  }

  const handleAdminToggle = (on) => {
    if (on && !isAdmin) {
      setUnlockOpen(true)
      setAdminMode(true)
      return
    }
    setAdminMode(on)
    if (!on) setUnlockOpen(false)
  }

  const handleCopyShareLink = async () => {
    const url = buildScheduleShareUrl(window.location.origin, config?.property_slug)
    try {
      await navigator.clipboard.writeText(url)
      toast.success('Link copied')
    } catch {
      window.prompt('Copy this link:', url)
    }
  }

  const handleSendScheduleLink = async () => {
    if (!config?.property_slug) return
    try {
      const links = await api.getClientLinks(config.property_slug)
      const href = composeScheduleEmail(
        links.schedule_url,
        config.property_name,
        listingParties,
        config.schedule_email_intro,
      )
      window.location.href = href
    } catch {
      toast.error('Could not open email draft')
    }
  }

  const handleExportAll = () => {
    if (events.length === 0) return
    const ics = eventsToIcs(events, tzid)
    const name = slugify(config?.property_name || 'schedule')
    downloadIcs(`${name}-schedule`, ics)
    toast.success('Schedule downloaded (.ics)')
  }

  const scrollToEvent = useCallback((event) => {
    if (!event?.id) return
    const el = document.getElementById(`event-${event.id}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
      el.classList.remove('timeline-flash')
      void el.offsetWidth
      el.classList.add('timeline-flash')
    }
  }, [])

  const handleSelectDate = (iso, dayEvents) => {
    if (!dayEvents?.length) return
    scrollToEvent(dayEvents[0])
  }

  const openNewEvent = useCallback((iso = null) => {
    setEditingEvent(null)
    setNewEventDate(iso)
    setEventDialogOpen(true)
  }, [])

  const handleCreateOnDate = useCallback(
    (iso) => {
      if (!isAdmin || !adminMode || isShare) return
      openNewEvent(iso)
    },
    [adminMode, isAdmin, isShare, openNewEvent],
  )

  const handleSaveEvent = async (payload) => {
    try {
      if (editingEvent) {
        await api.update(editingEvent.id, payload)
        toast.success('Event updated')
      } else {
        await api.create(config.property_slug, payload)
        toast.success('Event created')
      }
      setEventDialogOpen(false)
      setEditingEvent(null)
      setNewEventDate(null)
      load()
    } catch {
      toast.error('Could not save event')
    }
  }

  const handleToggleComplete = async (ev) => {
    try {
      await api.update(ev.id, { completed: !ev.completed })
      toast.success(ev.completed ? 'Marked incomplete' : 'Marked completed')
      load()
    } catch {
      toast.error('Could not update event')
    }
  }

  const handleDelete = async (ev) => {
    if (!(await confirmNear(`Delete “${ev.title}”?`, { confirmLabel: 'Delete' }))) return
    try {
      await api.remove(ev.id)
      toast.success('Event deleted')
      load()
    } catch {
      toast.error('Could not delete event')
    }
  }

  const handlePick = async (data) => {
    if (!pickEvent) return
    try {
      await api.pick(pickEvent.id, data)
      toast.success('Date confirmed — thank you!')
      setPickOpen(false)
      setPickEvent(null)
      load()
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Could not submit pick')
    }
  }

  const handleDrop = useCallback(
    async (ev, targetIso) => {
      if (!ev || !targetIso) return
      if (ev.status === 'awaiting_pick') {
        toast.info('Confirm a pick before moving this event.')
        return
      }
      if (ev.date === targetIso) return
      const dates = rescheduleDatesForDrop(ev, targetIso)
      if (!dates) return

      const snapshot = events
      setEvents((prev) =>
        prev.map((e) =>
          e.id === ev.id
            ? { ...e, ...dates, updated_at: new Date().toISOString() }
            : e,
        ),
      )
      try {
        const updated = await api.update(ev.id, dates)
        setEvents((prev) => prev.map((e) => (e.id === updated.id ? updated : e)))
        toast.success('Event moved')
      } catch {
        setEvents(snapshot)
        toast.error('Could not move event')
      }
    },
    [events],
  )

  const canDragCalendar = isAdmin && adminMode && !isShare
  const calendarDrag = useCalendarDrag({ enabled: canDragCalendar, onDrop: handleDrop })

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center font-body text-zinc-500">
        Loading schedule…
      </div>
    )
  }

  if (config && isShare && config.client_auth_required && !clientReady) {
    return (
      <ClientShareUnlockDialog
        propertySlug={config.property_slug}
        propertyName={config.property_name}
        onSuccess={async () => {
          setLoading(true)
          setClientReady(true)
          try {
            await loadListingData(config.property_slug)
          } catch {
            toast.error('Could not load schedule')
          } finally {
            setLoading(false)
          }
        }}
      />
    )
  }

  if (loadError === 'not_found') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-6 text-center font-body text-zinc-600">
        <h1 className="font-display text-2xl font-light text-zinc-950 mb-2">Schedule not found</h1>
        <p className="text-sm max-w-md">
          No transaction schedule exists for <span className="font-mono text-zinc-800">{propertyParam}</span>.
          Check the link you received or contact your agent.
        </p>
      </div>
    )
  }

  const propertyName = config?.property_name || 'Property'
  const siteHeaderUrl = effectiveHeaderImageUrl(config)
  const canExport = isShare || isAdmin
  const awaitingPickEvent = events.find((e) => e.status === 'awaiting_pick')

  const handleSelectDeal = (slug) => {
    const next = new URLSearchParams(searchParams)
    next.delete('view')
    next.set('property', slug)
    setShowDealMenu(false)
    setSearchParams(next)
  }

  return (
    <div className="min-h-screen bg-white" id="top">
      <Toaster position="top-center" />

      {!siteHeaderUrl && config?.owner_name && (
        <div className="branded-header border-b border-zinc-200" data-testid="branded-header">
          <BuiltInBanner name={config.owner_name} email={config.owner_email} />
        </div>
      )}
      {siteHeaderUrl && !headerImgFailed && (
        <div className="branded-header border-b border-zinc-200" data-testid="branded-header">
          <img
            src={sharpImageUrl(siteHeaderUrl, 2048)}
            alt={propertyName}
            className="branded-header-img"
            width={1024}
            height={76}
            decoding="sync"
            onError={() => setHeaderImgFailed(true)}
            data-testid="branded-header-img"
          />
        </div>
      )}

      <header
        className="relative min-h-[280px] sm:min-h-[360px] flex items-end hero-bg"
        style={{
          backgroundImage: config?.hero_image_url || config?.default_hero_image_url
            ? `linear-gradient(rgba(0,0,0,0.35), rgba(0,0,0,0.45)), url("${sharpImageUrl(config.hero_image_url || config.default_hero_image_url)}")`
            : 'linear-gradient(rgba(0,0,0,0.4), rgba(0,0,0,0.5))',
        }}
      >
        {isAdmin && !isShare && config?.property_slug && (
          <HeroPhotoButton
            propertySlug={config.property_slug}
            hasPhoto={Boolean(config.hero_image_url)}
            onSaved={(cfg) => setConfig(cfg)}
            className="absolute top-4 right-4 sm:right-10 z-10"
          />
        )}
        <div className="w-full max-w-7xl mx-auto px-6 sm:px-10 pb-10 sm:pb-14 pt-24">
          <p className="overline text-white/70 mb-3">
            {config?.schedule_type_label || 'Transaction schedule'} · {calendarMonths[0]?.year || new Date().getFullYear()}
            {!isShare && adminMode && isAdmin && (
              <span className="ml-3 border border-white/30 px-2 py-0.5">Admin</span>
            )}
          </p>
          <div className="relative inline-block" ref={dealMenuRef}>
            {isAdmin && !isShare ? (
              <button
                type="button"
                onClick={() => setShowDealMenu((v) => !v)}
                className="inline-flex items-center gap-2 font-property-title text-3xl sm:text-4xl text-white tracking-tight leading-tight hover:text-white/90"
              >
                {propertyName}
                <ChevronDown className="h-5 w-5 opacity-85" />
              </button>
            ) : (
              <h1 className="font-property-title text-3xl sm:text-4xl text-white tracking-tight leading-tight">
                {propertyName}
              </h1>
            )}
            {isAdmin && !isShare && showDealMenu && (
              <div className="absolute left-0 mt-2 min-w-[260px] max-h-80 overflow-auto border border-zinc-300 bg-white shadow-lg z-50">
                <label className="sticky top-0 flex items-center gap-2 border-b border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-500">
                  Sort
                  <select
                    aria-label="Sort listings"
                    value={dealSort}
                    onChange={(e) => {
                      setDealSort(e.target.value)
                      saveDealSort(e.target.value)
                    }}
                    className="flex-1 border border-zinc-300 bg-white px-1.5 py-1 text-xs text-zinc-800"
                  >
                    {DEAL_SORTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </label>
                {dealsLoading ? (
                  <p className="px-3 py-2 text-sm text-zinc-500">Loading deals…</p>
                ) : (
                  sortedDeals.map((row) => (
                    <button
                      key={row.property_slug}
                      type="button"
                      onClick={() => handleSelectDeal(row.property_slug)}
                      className={`w-full flex items-baseline justify-between gap-4 text-left px-3 py-2 text-sm hover:bg-zinc-50 ${
                        row.property_slug === config?.property_slug ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-700'
                      }`}
                    >
                      <span>
                        {row.property_name}
                        {row.active === false && <span className="ml-2 text-xs text-zinc-400">Closed</span>}
                      </span>
                      <span className="shrink-0 text-xs text-zinc-400">{dealSortNote(row, dealSort)}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
          <p className="font-body text-white/90 mt-4 text-lg">
            {config?.tagline || 'New Listing'}
            <span>{milestoneHeroSuffix(milestone, config?.launch_date_label)}</span>
          </p>
          {nextEvent && (
            <p className="font-body text-white/80 mt-3 text-sm sm:text-base">
              <span className="font-medium text-white">Next:</span> {nextEvent.title}
              {nextEvent.date && (
                <span>
                  {' '}
                  · {formatLongDate(nextEvent.date)}
                  {nextEvent.time && ` at ${nextEvent.time}`}
                </span>
              )}
            </p>
          )}
          <p className="font-body text-white/70 mt-2 text-sm">
            {stats.total} events · {stats.confirmed} confirmed
            {stats.awaiting > 0 && <> · {stats.awaiting} awaiting preference</>}
          </p>
        </div>
      </header>

      <div className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-zinc-200">
        <div className="max-w-7xl mx-auto px-6 sm:px-10 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {!isShare && (
              <label className="flex items-center gap-2 text-xs uppercase tracking-widest text-zinc-600">
                <Switch checked={adminMode} onCheckedChange={handleAdminToggle} />
                Admin
              </label>
            )}
            {isAdmin && adminMode && !isShare && (
              <>
                <Button variant="outline" className="rounded-none text-xs uppercase tracking-widest" onClick={() => openNewEvent()}>
                  <Plus className="h-4 w-4 mr-1" />
                  Add event
                </Button>
                <Button variant="outline" className="rounded-none text-xs uppercase tracking-widest" onClick={() => setImportOpen(true)}>
                  <Upload className="h-4 w-4 mr-1" />
                  Import timeline
                </Button>
                <Button variant="outline" className="rounded-none text-xs uppercase tracking-widest" onClick={handleCopyShareLink}>
                  <Link2 className="h-4 w-4 mr-1" />
                  Copy link
                </Button>
                <Button variant="outline" className="rounded-none text-xs uppercase tracking-widest" onClick={handleSendScheduleLink}>
                  <Mail className="h-4 w-4 mr-1" />
                  Send link
                </Button>
              </>
            )}
            <Button
              variant="outline"
              className="rounded-none text-xs uppercase tracking-widest"
              onClick={handleExportAll}
              disabled={!canExport || events.length === 0}
            >
              <Download className="h-4 w-4 mr-1" />
              Export .ics
            </Button>
          </div>
          {isAdmin && adminMode && !isShare && (
            <div className="flex flex-wrap gap-2">
            <Button variant="outline" className="rounded-none text-xs uppercase tracking-widest" onClick={() => navigate('/dashboard')}>
              <LayoutDashboard className="h-4 w-4 mr-1" />
              Dashboard
            </Button>
            {isSuperAdmin && (
            <Button
              className="rounded-none text-xs uppercase tracking-widest bg-zinc-950 text-white hover:bg-zinc-800"
              onClick={() => navigate('/admin/new-listing')}
            >
              <Plus className="h-4 w-4 mr-1" />
              New
            </Button>
            )}
            </div>
          )}
        </div>
      </div>

      <PickNotifications enabled={isAdmin && adminMode && !isShare} onPickReceived={load} />

      {isAdmin && adminMode && !isShare && awaitingPickEvent && (
        <div className="bg-amber-50 border-b border-amber-200">
          <div className="max-w-7xl mx-auto px-6 sm:px-10 py-4 flex flex-wrap items-center justify-between gap-3">
            <p className="font-body text-sm text-amber-950">
              <strong>{displayPickOwner(awaitingPickEvent.pick_owner, listingParties)}</strong> is choosing a date for{' '}
              <strong>{eventDisplayName(awaitingPickEvent)}</strong> ({(awaitingPickEvent.date_options || []).length} options).
            </p>
            <Button
              className="rounded-none text-xs uppercase tracking-widest shrink-0"
              onClick={() => {
                setPickEvent(awaitingPickEvent)
                setPickOpen(true)
              }}
            >
              Confirm date
            </Button>
          </div>
        </div>
      )}

      {isShare && awaitingPickEvent && (
        <div className="bg-amber-50 border-b border-amber-200">
          <div className="max-w-7xl mx-auto px-6 sm:px-10 py-4 flex flex-wrap items-center justify-between gap-3">
            <p className="font-body text-sm text-amber-950">
              <strong>{displayPickOwner(awaitingPickEvent.pick_owner, listingParties)}:</strong> please choose your preferred date for{' '}
              <strong>{eventDisplayName(awaitingPickEvent)}</strong> ({(awaitingPickEvent.date_options || []).length} options).
            </p>
            <Button
              className="rounded-none text-xs uppercase tracking-widest shrink-0"
              onClick={() => {
                setPickEvent(awaitingPickEvent)
                setPickOpen(true)
              }}
            >
              Pick a date
            </Button>
          </div>
        </div>
      )}

      <section className="max-w-7xl mx-auto px-6 sm:px-10 py-12 sm:py-16 print-calendar-section">
        {lastModifiedAt && (
          <div className="schedule-panel-card px-4 py-3 mb-4 print:border-zinc-400 text-center">
            <p className="as-of-line">
              <span className="as-of-label">Last updated:</span>
              <span className="as-of-datetime">{formatDateTime(lastModifiedAt, tzid)}</span>
            </p>
          </div>
        )}
        <p className="section-subhead text-zinc-400 mb-2">01 — Calendar</p>
        <h2 className="section-heading">{calendarRangeTitle}</h2>
        <p className="font-body text-zinc-500 text-sm mt-2 mb-6 max-w-2xl">
          The same events as the timeline below, shown on a month calendar.
        </p>
        <div className="font-body text-zinc-500 mb-6 text-sm space-y-1">
          <p className="inline-flex items-center gap-1.5">
            <MousePointerClick className="h-3.5 w-3.5" />
            Double-clicking on an event jumps to the event in the timeline.
          </p>
          <p className="inline-flex items-center gap-1.5">
            <MousePointer2 className="h-3.5 w-3.5" />
            Hovering over an event provides details about the event.
          </p>
          {canDragCalendar && (
            <p className="inline-flex items-center gap-1.5 print:hidden">
              <MoveRight className="h-3.5 w-3.5" />
              Drag and drop an event to move it to a different day.
            </p>
          )}
        </div>

        <p className="font-body text-zinc-500 mb-6 text-sm print:hidden">
          Colors show who must be on site (legend under each month).
          {stats.awaiting > 0 && ' ? = a client is still choosing a date.'}
        </p>

        {canDragCalendar && (
          <p className="font-body text-zinc-500 mb-4 text-xs print:hidden">
            Click a blank day to add an event. Long-press on touch to start dragging. In the timeline, hover the blue
            calendar icon for Add to calendar. Mark done in the timeline or event editor.
          </p>
        )}

        <CalendarStack
          months={calendarMonths}
          events={events}
          onSelectDate={handleSelectDate}
          draggable={canDragCalendar}
          drag={calendarDrag}
          onScrollToEvent={scrollToEvent}
          listingParties={listingParties}
          adminCreate={canDragCalendar}
          onCreateOnDate={handleCreateOnDate}
        />
      </section>

      {isAdmin && adminMode && !isShare && config?.property_slug && config.deal_type !== 'purchase' && (
        <OffersSection slug={config.property_slug} onChanged={load} />
      )}

      <DeadlinesSection
        slug={config?.property_slug}
        config={config}
        deadlines={isShare ? deadlines.filter((d) => d.client_visible) : deadlines}
        isAdmin={isAdmin && adminMode && !isShare}
        onChanged={load}
      />

      <DocumentsSection
        documents={isShare ? documents.filter((d) => d.client_visible) : documents}
        isAdmin={isAdmin && adminMode && !isShare}
        onSave={async (payload, existing, file, opts) => {
          try {
            const saved = existing
              ? await api.updateDocument(existing.id, payload)
              : await api.createDocument(config.property_slug, payload)
            if (file) await api.uploadDocumentFile(saved.id, file)
            let note = ''
            if (opts?.addToStarter) {
              try {
                const r = await tx.addStarterItem(config.deal_type === 'purchase' ? 'purchase' : 'listing', {
                  name: payload.name,
                  supplied_by: payload.supplied_by,
                  signers: payload.signers.map((s) => s.role),
                })
                note = r.added ? ' and added to the starter list' : ' (already on the starter list)'
              } catch (err) {
                note = `. Not added to the starter list: ${errorText(err, 'error')}`
              }
            }
            toast.success((existing ? 'Document updated' : 'Document added') + note)
            await loadListingData(config.property_slug)
            return true
          } catch (err) {
            toast.error(err.response?.data?.detail || 'Could not save document')
            await loadListingData(config.property_slug)
            return false
          }
        }}
        onQuickUpdate={async (doc, patch) => {
          setDocuments((list) => list.map((d) => (d.id === doc.id ? { ...d, ...patch } : d)))
          try {
            await api.updateDocument(doc.id, patch)
          } catch {
            toast.error('Could not save change')
          }
          await loadListingData(config.property_slug)
        }}
        onDelete={async (doc) => {
          if (!(await confirmNear(`Delete “${doc.name}”${doc.file_name ? ' and its file' : ''}?`, { confirmLabel: 'Delete' }))) return
          await api.deleteDocument(doc.id)
          toast.success('Document deleted')
          await loadListingData(config.property_slug)
        }}
        onOpenFile={async (doc) => {
          try {
            await api.openDocumentFile(config.property_slug, doc)
          } catch {
            toast.error('Could not open file')
          }
        }}
        onRemoveFile={async (doc) => {
          if (!(await confirmNear(`Remove the file from “${doc.name}”?`, { confirmLabel: 'Remove' }))) return null
          const updated = await api.deleteDocumentFile(doc.id)
          toast.success('File removed')
          await loadListingData(config.property_slug)
          return updated
        }}
        onAddStarter={async () => {
          const { added } = await api.addStarterDocuments(config.property_slug)
          toast.success(added ? `Added ${added} document${added === 1 ? '' : 's'}` : 'Starter list is already here')
          await loadListingData(config.property_slug)
        }}
        onRequest={async (doc, form) => {
          try {
            await tx.requestDocument(doc.id, form)
            toast.success(`Request sent to ${form.to}`)
            await loadListingData(config.property_slug)
            return true
          } catch (err) {
            toast.error(errorText(err, 'Could not send request'))
            return false
          }
        }}
        onExport={async () => {
          const t = toast.loading('Building closing file…')
          try {
            await tx.exportClosingFile(config.property_slug)
            toast.success('Closing file downloaded', { id: t })
          } catch {
            toast.error('Could not build closing file', { id: t })
          }
        }}
        onInboxChanged={() => loadListingData(config.property_slug)}
        inbox={inbox}
        contacts={contacts}
        propertyName={config?.property_name || ''}
        dealType={config?.deal_type === 'purchase' ? 'purchase' : 'listing'}
        agentName={agentProfile?.agent?.name || ''}
      />

      <ContactsSection
        slug={config?.property_slug}
        listingContacts={listingContacts}
        contacts={contacts}
        isAdmin={isAdmin && adminMode && !isShare}
        onChanged={() => loadListingData(config.property_slug)}
      />

      <NotesSection
        notes={notes}
        isAdmin={isAdmin && adminMode && !isShare}
        onSave={async (payload, existing) => {
          if (existing) {
            await api.updateNote(existing.id, payload)
            toast.success('Note updated')
          } else {
            await api.createNote(config.property_slug, payload)
            toast.success('Note added')
          }
          await loadListingData(config.property_slug)
        }}
        onDelete={async (note) => {
          if (!(await confirmNear('Delete this note?', { confirmLabel: 'Delete' }))) return
          await api.deleteNote(note.id)
          toast.success('Note deleted')
          await loadListingData(config.property_slug)
        }}
      />

      <section className="schedule-section-divider max-w-7xl mx-auto px-6 sm:px-10 pt-12 sm:pt-16 pb-20 sm:pb-28">
        <div className="flex items-center justify-between mb-8">
          <div>
            <p className="section-subhead text-zinc-400 mb-2">06 — Timeline</p>
            <h2 className="section-heading">{calendarRangeTitle}</h2>
            <p className="font-body text-zinc-500 text-sm mt-2 max-w-2xl">
              The same events as the calendar above, in date order with full detail.
            </p>
          </div>
          <a href="#top" className="text-xs uppercase tracking-widest text-zinc-500 hover:text-zinc-950">
            Back to top
          </a>
        </div>

        <Timeline
          events={events}
          listingParties={listingParties}
          isAdmin={isAdmin && adminMode && !isShare}
          isShare={isShare}
          tzid={tzid}
          propertySlug={config?.property_slug}
          onEdit={(e) => { setEditingEvent(e); setNewEventDate(null); setEventDialogOpen(true) }}
          onDelete={handleDelete}
          onToggleComplete={handleToggleComplete}
          onPickRequested={(e) => { setPickEvent(e); setPickOpen(true) }}
          onChanged={load}
        />
      </section>

      {isAdmin && adminMode && !isShare && config && (
        <section className="schedule-section-divider max-w-7xl mx-auto px-6 sm:px-10 pt-10 pb-12 sm:pb-16">
          <p className="section-subhead text-zinc-500 mb-2">07 — Admin</p>
          <ListingAdminPanel
            propertySlug={config.property_slug}
            propertyName={config.property_name}
            config={config}
            dealType={config.deal_type}
            events={events}
            listingParties={listingParties}
            scheduleEmailIntro={config.schedule_email_intro}
            isSuperAdmin={isSuperAdmin}
            onPartiesSaved={load}
          />
          <HistoryPanel slug={config.property_slug} refreshKey={lastModifiedAt} />
        </section>
      )}

      {isAdmin && adminMode && !isShare && config && (
        <section className="schedule-section-divider max-w-7xl mx-auto px-6 sm:px-10 pt-10 pb-12 sm:pb-16">
          <p className="section-subhead text-zinc-500 mb-2">08 — Settings</p>
          <CalendarMonthsPanel
            propertySlug={config.property_slug}
            config={config}
            autoMonths={computeCalendarMonths({ ...config, calendar_auto: true }, events)}
            onSaved={load}
          />
          <label className="flex items-center gap-3 border border-zinc-200 bg-zinc-50 p-4 mb-3 text-sm font-body text-zinc-800">
            <Switch
              checked={config.active !== false}
              onCheckedChange={async (on) => {
                try {
                  await api.updateConfig(config.property_slug, { active: on })
                  toast.success(on ? 'Listing is active' : 'Listing is closed')
                  load()
                } catch {
                  toast.error('Could not save')
                }
              }}
            />
            <span>
              <span className="font-medium">Active</span>
              <span className="block text-xs text-zinc-500">
                Turn off when the deal closes or ends. Closed listings are left off the Dashboard calendar and listing table.
              </span>
            </span>
          </label>
          <label className="flex items-center gap-3 border border-zinc-200 bg-zinc-50 p-4 mb-6 text-sm font-body text-zinc-800">
            <Switch
              checked={config.reminders_enabled !== false}
              onCheckedChange={async (on) => {
                try {
                  await api.updateConfig(config.property_slug, { reminders_enabled: on })
                  toast.success(on ? 'Daily reminders on' : 'Daily reminders off')
                  load()
                } catch {
                  toast.error('Could not save')
                }
              }}
            />
            <span>
              <span className="font-medium">Daily reminder emails</span>
              <span className="block text-xs text-zinc-500">
                One email each morning with deadlines due soon, late documents, missing signatures and tomorrow’s events. Goes to the notify email for this listing.
              </span>
            </span>
          </label>
          <ListingSettingsPanel
            propertySlug={config.property_slug}
            config={config}
            listingParties={listingParties}
            isSuperAdmin={isSuperAdmin}
            onSaved={load}
          />
        </section>
      )}

      {isShare && (
        <footer className="schedule-section-divider py-8 text-center text-sm text-zinc-500 font-body">
          <p className="text-xs">Shared client view — pick your date when prompted.</p>
        </footer>
      )}

      <AdminUnlockDialog
        open={unlockOpen}
        onOpenChange={(open) => {
          setUnlockOpen(open)
          if (!open && !isAdmin) setAdminMode(false)
        }}
        onSuccess={handleAdminSuccess}
      />

      <OwnerSetupDialog
        open={ownerSetupOpen}
        onOpenChange={(open) => {
          if (!open) {
            sessionStorage.setItem('owner_setup_later', '1')
            setOwnerSetupLater(true)
          }
        }}
        onSaved={() => load()}
      />
      <OnboardingDialog
        open={onboardingOpen}
        onOpenChange={setOnboardingOpen}
        agentName={agentProfile?.agent?.name}
        onComplete={handleOnboardingComplete}
      />

      <EventDialog
        open={eventDialogOpen}
        onOpenChange={(open) => {
          setEventDialogOpen(open)
          if (!open) {
            setEditingEvent(null)
            setNewEventDate(null)
          }
        }}
        initial={editingEvent}
        defaultDate={newEventDate}
        listingParties={listingParties}
        eventTitleOptions={eventTitleOptions}
        categoryOptions={categoryOptions}
        contacts={contacts}
        onSubmit={handleSaveEvent}
      />

      <TimelineImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        propertySlug={config?.property_slug}
        tzid={tzid}
        onImported={load}
      />

      <PickDateDialog
        open={pickOpen}
        onOpenChange={setPickOpen}
        event={pickEvent}
        isAdmin={isAdmin && adminMode && !isShare}
        onSubmit={handlePick}
      />

    </div>
  )
}
