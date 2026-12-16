import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import api from '@/lib/scheduleApi'
import { HEADER_IMAGE_SPEC } from '@/lib/imageSpecs'
import BuiltInBanner from '@/components/schedule/BuiltInBanner'
import ImageSpecBlock from '@/components/schedule/ImageSpecBlock'
import HeroPhotoButton from '@/components/schedule/HeroPhotoButton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { confirmNear } from '../../lib/confirmNear'

// Site-wide banner above the photo on every listing.
export default function SiteHeaderPanel({ onSaved }) {
  const [current, setCurrent] = useState('')
  const [urlInput, setUrlInput] = useState('')
  const [saving, setSaving] = useState(false)
  const [owner, setOwner] = useState({ name: '', email: '' })
  const builtIn = !current

  useEffect(() => {
    api
      .getSiteBrand()
      .then((data) => {
        const url = data.header_image_url || ''
        setCurrent(url)
        setUrlInput(url.startsWith('http') ? url : '')
      })
      .catch(() => toast.error('Could not load the header banner'))
    api.getOwner().then(setOwner).catch(() => {})
  }, [])

  const saveUrl = async (url, message) => {
    setSaving(true)
    try {
      const data = await api.updateSiteBrand({ header_image_url: url })
      setCurrent(data.header_image_url || '')
      toast.success(message)
      onSaved?.()
    } catch {
      toast.error('Could not save the header banner')
    } finally {
      setSaving(false)
    }
  }

  const upload = async (file) => {
    const data = await api.uploadHeaderImage(file)
    setCurrent(data.header_image_url)
    return data
  }

  return (
    <div className="schedule-panel-card p-4 space-y-3" data-testid="site-header-panel">
      <p className="text-xs uppercase tracking-widest text-zinc-500 font-medium">Header banner</p>
      <p className="text-sm text-zinc-600 font-body leading-snug">
        The strip above the photo on every listing. Upload your own from your computer.
      </p>
      <div className="border border-zinc-200 bg-zinc-50 p-2">
        {current ? (
          <img src={current} alt="Current header banner" className="max-h-16 w-auto max-w-full" />
        ) : owner.name ? (
          <BuiltInBanner name={owner.name} email={owner.email} className="bg-white" />
        ) : (
          <p className="p-2 text-xs text-zinc-500 font-body">Add your name in Your details to show it here.</p>
        )}
      </div>
      <p className="text-xs text-zinc-500 font-body">{builtIn ? 'Shows the built-in banner: your name and email.' : 'Shows your banner.'}</p>
      <div className="flex flex-wrap items-center gap-3">
        <HeroPhotoButton
          hasPhoto={!builtIn}
          upload={upload}
          onSaved={() => onSaved?.()}
          addLabel="Add header"
          changeLabel="Change header"
          savedMessage="Header saved"
          className="!border-zinc-300 !bg-zinc-950 hover:!bg-zinc-800"
        />
        {!builtIn && (
          <Button type="button" variant="ghost" className="rounded-none text-xs text-red-600" disabled={saving}
            onClick={async () => (await confirmNear('Go back to the built-in banner?', { confirmLabel: 'Use built-in', danger: false })) && saveUrl('', 'Built-in banner restored')}>
            Use built-in banner
          </Button>
        )}
      </div>
      <details className="text-sm font-body">
        <summary className="cursor-pointer text-zinc-600">Or use a banner that is already online</summary>
        <div className="mt-2 space-y-2">
          <Label htmlFor="site-header-url">Web address of the banner</Label>
          <Input
            id="site-header-url"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            className="rounded-none font-mono text-xs"
            placeholder="https://…"
          />
          <Button
            type="button"
            className="rounded-none text-xs uppercase tracking-widest bg-zinc-950 text-white hover:bg-zinc-800"
            disabled={saving || !urlInput.trim()}
            onClick={() => saveUrl(urlInput.trim(), 'Header saved')}
          >
            {saving ? 'Saving…' : 'Use this address'}
          </Button>
        </div>
      </details>
      <ImageSpecBlock spec={HEADER_IMAGE_SPEC} />
    </div>
  )
}
