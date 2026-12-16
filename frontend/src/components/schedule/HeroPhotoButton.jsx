import { useRef, useState } from 'react'
import { ImagePlus } from 'lucide-react'
import { toast } from 'sonner'
import api from '@/lib/scheduleApi'

// "Add photo" / "Change photo" on the listing photo. Opens the file picker and uploads.
// upload: optional (file) => Promise, for photos other than this listing's (the default photo).
export default function HeroPhotoButton({
  propertySlug,
  hasPhoto,
  onSaved,
  className = '',
  upload: uploadFn = null,
  addLabel = 'Add photo',
  changeLabel = 'Change photo',
  savedMessage = 'Photo saved',
}) {
  const input = useRef(null)
  const [busy, setBusy] = useState(false)

  const upload = async (file) => {
    if (!file) return
    setBusy(true)
    try {
      const cfg = uploadFn ? await uploadFn(file) : await api.uploadPhoto(propertySlug, file)
      toast.success(savedMessage)
      onSaved?.(cfg)
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Could not save the photo')
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  return (
    <>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
        data-testid="hero-photo-input" onChange={(e) => upload(e.target.files?.[0])} />
      <button type="button" disabled={busy} onClick={() => input.current?.click()}
        className={`inline-flex items-center gap-1.5 border border-white/40 bg-black/30 px-3 py-1.5 text-xs uppercase tracking-widest text-white hover:bg-black/50 disabled:opacity-60 ${className}`}>
        <ImagePlus className="h-4 w-4" />
        {busy ? 'Uploading…' : hasPhoto ? changeLabel : addLabel}
      </button>
    </>
  )
}
