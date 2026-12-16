import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import api from '@/lib/scheduleApi'
import HeroPhotoButton from '@/components/schedule/HeroPhotoButton'
import { Button } from '@/components/ui/button'
import { confirmNear } from '../../lib/confirmNear'

// Site-wide: the photo every listing shows until it has a photo of its own.
export default function DefaultPhotoPanel({ onSaved }) {
  const [url, setUrl] = useState('')
  const [custom, setCustom] = useState(false)

  const show = (r) => {
    setUrl(r.default_photo_url || '')
    setCustom(Boolean(r.custom))
  }

  useEffect(() => {
    api.getDefaultPhoto().then(show).catch(() => {})
  }, [])

  const upload = async (file) => {
    const r = await api.uploadDefaultPhoto(file)
    show(r)
    return r
  }

  const remove = async () => {
    if (!(await confirmNear('Go back to the built-in photo?', { confirmLabel: 'Use built-in', danger: false }))) return
    try {
      show(await api.removeDefaultPhoto())
      toast.success('Built-in photo restored')
      onSaved?.()
    } catch {
      toast.error('Could not change the default photo')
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
        <span className="text-xs text-zinc-500 font-body">{custom ? 'Your photo.' : 'Built-in photo.'}</span>
        <HeroPhotoButton
          hasPhoto={custom}
          upload={upload}
          onSaved={() => onSaved?.()}
          className="!border-zinc-300 !bg-zinc-950 hover:!bg-zinc-800"
        />
        {custom && (
          <Button type="button" variant="ghost" className="rounded-none text-xs text-red-600" onClick={remove}>
            Use built-in photo
          </Button>
        )}
      </div>
    </div>
  )
}
