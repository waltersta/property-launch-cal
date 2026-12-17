import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { toast } from 'sonner'
import tx, { errorText } from '@/lib/txApi'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

// Senders whose forwarded agreements are read at once. Agents' own emails are always read.
export default function AllowedSenders({ refreshKey = 0 }) {
  const [senders, setSenders] = useState(null)
  const [adding, setAdding] = useState('')

  useEffect(() => {
    tx.listIntakeSenders().then((d) => setSenders(d.senders)).catch(() => setSenders(null))
  }, [refreshKey])

  if (!senders) return null

  const save = async (next, msg) => {
    try {
      const d = await tx.saveIntakeSenders(next)
      setSenders(d.senders)
      toast.success(msg)
      return true
    } catch (err) {
      toast.error(errorText(err, 'Could not save'))
      return false
    }
  }

  const add = async (e) => {
    e.preventDefault()
    const v = adding.trim()
    if (!v) return
    if (await save([...senders, v], `Added ${v}`)) setAdding('')
  }

  return (
    <div className="border border-zinc-200 p-3 space-y-2 font-body" data-testid="allowed-senders">
      <p className="text-sm text-zinc-900 font-medium">Allowed senders</p>
      <p className="text-xs text-zinc-500">
        Agreements from these addresses are read at once. Agents’ own emails are always read. Use @domain.com for a whole company.
      </p>
      <ul className="flex flex-wrap gap-2">
        {senders.length === 0 && <li className="text-sm text-zinc-500">None yet.</li>}
        {senders.map((s) => (
          <li key={s} className="inline-flex items-center gap-1 border border-zinc-300 bg-zinc-50 px-2 py-0.5 text-sm">
            {s}
            <button type="button" aria-label={`Remove ${s}`} className="text-zinc-500 hover:text-red-600"
              onClick={() => save(senders.filter((x) => x !== s), `Removed ${s}`)}>
              <X className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex flex-wrap gap-2">
        <Input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="name@example.com or @example.com"
          className="rounded-none h-8 text-sm w-72" aria-label="Sender to add" />
        <Button type="submit" size="sm" variant="outline" className="rounded-none h-8 text-xs">Add sender</Button>
      </form>
    </div>
  )
}
