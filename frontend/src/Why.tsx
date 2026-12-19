import { motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { api, type Guest, type Plan } from './api'

const ORDER = ['LOCKED', 'APART_FROM', 'RULE', 'WARM_PRIORITY', 'ON_RAMP', 'MOVED', 'WITH_FAMILY', 'WITH_GROUP', 'QUIET', 'STAGE_VIEW']

/** "Why here?" for one guest, in the side panel: only the solver's own reasons for this guest. */
export default function Why({ eventId, guest, plan, onClose, onTable }: {
  eventId: string; guest: Guest; plan: Plan; onClose: () => void; onTable: (id: string) => void
}) {
  const [line, setLine] = useState<string | null>(null)
  const [head, ...others] = plan.reasons[guest.id] ?? []
  // 1 to 3 reasons, only ones the solver recorded for this guest, most telling first
  const rank = (c: string) => { const i = ORDER.indexOf(c); return i < 0 ? ORDER.length : i }
  const rest = others.filter(r => r.code !== 'STAYED').sort((a, b) => rank(a.code) - rank(b.code)).slice(0, 3)

  useEffect(() => {
    let live = true
    api.why(eventId, guest.id).then(r => live && setLine(r.line)).catch(() => {})
    return () => { live = false }
  }, [eventId, guest.id, plan.version])

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [onClose])

  return (
    <motion.section className="block why" aria-label={`Why ${guest.name} sits here`}
                    initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}>
      <div className="td-head">
        <div>
          <h2 className="td-title">{guest.name}</h2>
          <p className="small muted">{[guest.relation, guest.side && `${guest.side}'s side`, guest.age !== null && `${guest.age} yrs`].filter(Boolean).join(' · ')}</p>
        </div>
        <button className="btn btn-quiet" onClick={onClose}>Close</button>
      </div>
      {head && <button className="why-table" onClick={() => onTable(head.table as string)}>{head.text as string}</button>}
      <h3 className="why-h">Why this table</h3>
      <ul className="why-list">
        {rest.map((r, i) => <li key={i} className={`why-${r.code.toLowerCase()}`}>{r.text as string}</li>)}
        {rest.length === 0 && <li className="faint">No special needs or rules for this guest: seated with their party.</li>}
      </ul>
      {line && <p className="why-line"><span className="faint small">In short</span> {line}</p>}
    </motion.section>
  )
}
