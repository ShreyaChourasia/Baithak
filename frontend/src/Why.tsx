import { motion } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api, type Guest, type Plan } from './api'

/** "Why here?": the deterministic reasons for one guest's seat, anchored to their dot. */
export default function Why({ eventId, guest, plan, anchor, onClose }: {
  eventId: string; guest: Guest; plan: Plan; anchor: DOMRect; onClose: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: -9999, top: 0 })
  const [line, setLine] = useState<string | null>(null)
  const reasons = plan.reasons[guest.id] ?? []
  const [head, ...rest] = reasons

  useEffect(() => {
    let live = true
    api.why(eventId, guest.id).then(r => live && setLine(r.line)).catch(() => {})
    return () => { live = false }
  }, [eventId, guest.id, plan.version])

  useLayoutEffect(() => {  // beside the dot, flipped/clamped to stay on screen
    const b = box.current!.getBoundingClientRect()
    const gap = 14
    let left = anchor.right + gap
    if (left + b.width > innerWidth - 12) left = anchor.left - gap - b.width
    left = Math.max(12, Math.min(left, innerWidth - b.width - 12))
    const top = Math.max(12, Math.min(anchor.top + anchor.height / 2 - 40, innerHeight - b.height - 12))
    setPos({ left, top })
  }, [anchor, guest.id])

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    const click = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) onClose() }
    addEventListener('keydown', key)
    const t = setTimeout(() => addEventListener('pointerdown', click))
    box.current?.focus()
    return () => { removeEventListener('keydown', key); removeEventListener('pointerdown', click); clearTimeout(t) }
  }, [onClose])

  return createPortal(
    <motion.div ref={box} className="why" role="dialog" aria-label={`Why ${guest.name} sits here`} tabIndex={-1}
         style={{ left: pos.left, top: pos.top }} initial={{ opacity: 0, y: 6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
         transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}>
      <div className="why-head">
        <div>
          <p className="why-name">{guest.name}</p>
          <p className="small muted">{[guest.relation, guest.side && `${guest.side}'s side`, guest.age !== null && `${guest.age}`].filter(Boolean).join(' · ')}</p>
        </div>
        <button className="btn btn-quiet btn-xs" onClick={onClose} aria-label="Close">Close</button>
      </div>
      {head && <p className="why-table">{head.text as string}</p>}
      <h3 className="why-h">Why here?</h3>
      <ul className="why-list">
        {rest.map((r, i) => <li key={i} className={`why-${r.code.toLowerCase()}`}>{r.text as string}</li>)}
        {rest.length === 0 && <li className="faint">No special needs or rules for this guest: seated with their party.</li>}
      </ul>
      {line && <p className="why-line"><span className="faint small">In short</span> {line}</p>}
    </motion.div>,
    document.body,
  )
}
