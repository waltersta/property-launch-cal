import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import api from '@/lib/scheduleApi'
import HeroPhotoButton from '@/components/schedule/HeroPhotoButton'
import { Button } from '@/components/ui/button'

// Site-wide: the photo every listing shows until it has a photo of its own.
export default function DefaultPhotoPanel({ onSaved }) {
  const [url, setUrl] = useState('')

  useEffect(() => {
    api.getDefaultPhoto().then((r) => setUrl(r.default_photo_url || '')).catch(() => {})
  }, [])

  const upload = async (file) => {
    const r = await api.uploadDefaultPhoto(file)
    setUrl(r.default_photo_url || '')
    return r
  }

  const remove = async () => {
    if (!window.confirm('Remove the default photo? Listings without their own photo will show a dark background.')) return
    try {
      await api.removeDefaultPhoto()
      setUrl('')
      toast.success('Default photo removed')
      onSaved?.()
    } catch {
      toast.error('Could not remove the default photo')
    }
  }

  return (
    <div className="schedule-panel-card p-4 space-y-3 md:col-span-2" data-testid="default-photo-panel">
      <p className="text-xs uppercase tracking-widest text-zinc-500 font-medium">Default photo</p>
      <p className="text-sm text-zinc-600 font-body leading-snug">
        Every listing without its own photo shows this photo. A photo added to a listing replaces it on that listing only.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <div
          className="h-24 w-40 border border-zinc-200 bg-zinc-800 bg-cover bg-center"
          style={url ? { backgroundImage: `url("${url}")` } : undefined}
          aria-label={url ? 'Default photo' : 'No default photo'}
        />
        <HeroPhotoButton
          hasPhoto={Boolean(url)}
          upload={upload}
          onSaved={() => onSaved?.()}
          className="!border-zinc-300 !bg-zinc-950 hover:!bg-zinc-800"
        />
        {url && (
          <Button type="button" variant="ghost" className="rounded-none text-xs text-red-600" onClick={remove}>
            Remove default photo
          </Button>
        )}
      </div>
    </div>
  )
}
