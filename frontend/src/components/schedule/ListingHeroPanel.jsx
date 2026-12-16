import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import api from '@/lib/scheduleApi'
import { HERO_IMAGE_SPEC } from '@/lib/imageSpecs'
import ImageSpecBlock from '@/components/schedule/ImageSpecBlock'
import HeroPhotoButton from '@/components/schedule/HeroPhotoButton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { confirmNear } from '../../lib/confirmNear'

export default function ListingHeroPanel({ propertySlug, config, onSaved }) {
  const [heroImageUrl, setHeroImageUrl] = useState('')
  const [saving, setSaving] = useState(false)
  const current = config?.hero_image_url || ''
  const fallback = config?.default_hero_image_url || ''
  const shown = current || fallback
  const uploaded = current.startsWith('/api/config/photo/')

  useEffect(() => {
    if (!config) return
    setHeroImageUrl(uploaded ? '' : current)
  }, [config, current, uploaded])

  const saveUrl = async (url) => {
    if (!propertySlug) return
    setSaving(true)
    try {
      await api.updateConfig(propertySlug, { hero_image_url: url })
      toast.success(url ? 'Photo saved' : 'Photo removed')
      onSaved?.()
    } catch {
      toast.error('Could not save the photo')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="schedule-panel-card p-4 space-y-3 md:col-span-2" data-testid="listing-hero-panel">
      <p className="text-xs uppercase tracking-widest text-zinc-500 font-medium">Listing photo</p>
      <p className="text-sm text-zinc-600 font-body leading-snug">
        The photo behind the listing name. Upload one from your computer. You can also use the Add photo or Change
        photo button on the photo at the top of the page.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <div
          className="h-24 w-40 border border-zinc-200 bg-zinc-800 bg-cover bg-center"
          style={shown ? { backgroundImage: `url("${shown}")` } : undefined}
          aria-label={shown ? 'Current photo' : 'No photo'}
        />
        {!current && (
          <span className="text-xs text-zinc-500 font-body">{fallback ? 'Shows the default photo.' : 'No photo.'}</span>
        )}
        <HeroPhotoButton
          propertySlug={propertySlug}
          hasPhoto={Boolean(current)}
          onSaved={() => onSaved?.()}
          className="!border-zinc-300 !bg-zinc-950 hover:!bg-zinc-800"
        />
        {current && (
          <Button type="button" variant="ghost" className="rounded-none text-xs text-red-600" disabled={saving}
            onClick={async () => (await confirmNear('Remove the photo from this listing?', { confirmLabel: 'Remove' })) && saveUrl('')}>
            Remove photo
          </Button>
        )}
      </div>
      <details className="text-sm font-body">
        <summary className="cursor-pointer text-zinc-600">Or use a photo that is already online</summary>
        <div className="mt-2 space-y-2">
          <Label htmlFor="admin-hero-url">Web address of the photo</Label>
          <Input
            id="admin-hero-url"
            value={heroImageUrl}
            onChange={(e) => setHeroImageUrl(e.target.value)}
            className="rounded-none font-mono text-xs"
            placeholder="https://…"
          />
          <Button
            type="button"
            className="rounded-none text-xs uppercase tracking-widest bg-zinc-950 text-white hover:bg-zinc-800"
            disabled={saving || !heroImageUrl.trim()}
            onClick={() => saveUrl(heroImageUrl.trim())}
          >
            {saving ? 'Saving…' : 'Use this address'}
          </Button>
        </div>
      </details>
      <ImageSpecBlock spec={HERO_IMAGE_SPEC} />
    </div>
  )
}
