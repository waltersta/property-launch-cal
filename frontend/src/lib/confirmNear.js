// A small confirm box that opens next to the button that was clicked,
// in place of the browser's confirm(), which always opens at the top of the window.
// Returns a Promise<boolean>.

let lastTarget = null
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => { lastTarget = e.target }, true)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') lastTarget = e.target
  }, true)
}

let closeOpen = null

function anchorEl() {
  const el = lastTarget instanceof Element ? lastTarget : document.activeElement
  if (!(el instanceof Element) || !el.isConnected) return null
  return el.closest('button, a, [role="button"], label') || el
}

export function confirmNear(message, { confirmLabel = 'OK', danger = true } = {}) {
  closeOpen?.(false)
  const anchor = anchorEl()
  const container = anchor?.closest('[role="dialog"]') || document.body
  const inDialog = container !== document.body

  return new Promise((resolve) => {
    const box = document.createElement('div')
    box.setAttribute('role', 'alertdialog')
    box.setAttribute('aria-modal', 'false')
    box.setAttribute('data-testid', 'confirm-near')
    box.className = 'z-[60] w-max max-w-[320px] border border-zinc-300 bg-white p-4 text-sm text-zinc-900 shadow-lg'
    box.style.position = inDialog ? 'absolute' : 'fixed'
    box.style.pointerEvents = 'auto'

    const text = document.createElement('p')
    text.className = 'mb-3 leading-snug'
    text.textContent = message
    box.appendChild(text)

    const row = document.createElement('div')
    row.className = 'flex justify-end gap-2'
    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.textContent = 'Cancel'
    cancel.className = 'h-8 border border-zinc-300 bg-white px-3 text-xs uppercase tracking-wider hover:bg-zinc-50'
    const ok = document.createElement('button')
    ok.type = 'button'
    ok.textContent = confirmLabel
    ok.className = `h-8 px-3 text-xs uppercase tracking-wider text-white ${danger ? 'bg-red-600 hover:bg-red-700' : 'bg-zinc-950 hover:bg-zinc-800'}`
    row.append(cancel, ok)
    box.appendChild(row)
    container.appendChild(box)

    const place = () => {
      const gap = 6
      const margin = 8
      const vw = window.innerWidth
      const vh = window.innerHeight
      const bw = box.offsetWidth
      const bh = box.offsetHeight
      const r = anchor?.isConnected ? anchor.getBoundingClientRect() : { top: vh / 2, bottom: vh / 2, left: vw / 2, right: vw / 2 }
      // Keep the box inside the window, and inside the open dialog if there is one.
      const c = inDialog ? container.getBoundingClientRect() : null
      const minX = Math.max(margin, (c?.left ?? 0) + margin)
      const maxX = Math.min(vw, c?.right ?? vw) - margin
      const minY = Math.max(margin, (c?.top ?? 0) + margin)
      const maxY = Math.min(vh, c?.bottom ?? vh) - margin
      // Right edge lines up with the button's right edge.
      let left = Math.min(Math.max(minX, r.right - bw), maxX - bw)
      let top = r.bottom + gap
      if (top + bh > maxY && r.top - gap - bh >= minY) top = r.top - gap - bh
      top = Math.max(minY, Math.min(top, maxY - bh))
      if (c) {
        left = left - c.left + container.scrollLeft
        top = top - c.top + container.scrollTop
      }
      box.style.left = `${left}px`
      box.style.top = `${top}px`
    }
    place()

    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false) }
    }
    const onDown = (e) => { if (!box.contains(e.target)) finish(false) }
    const onScroll = () => place()

    function finish(value) {
      if (closeOpen !== finish) return
      closeOpen = null
      window.removeEventListener('keydown', onKey, true)
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
      box.remove()
      if (anchor?.isConnected && typeof anchor.focus === 'function') anchor.focus({ preventScroll: true })
      resolve(value)
    }
    closeOpen = finish

    cancel.addEventListener('click', () => finish(false))
    ok.addEventListener('click', () => finish(true))
    // On window so it runs before a dialog's own Esc handler.
    window.addEventListener('keydown', onKey, true)
    // Wait a tick so the click that opened the box does not close it.
    setTimeout(() => document.addEventListener('pointerdown', onDown, true), 0)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    ok.focus({ preventScroll: true })
  })
}
