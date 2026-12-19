import { motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Guest, Plan } from './api'

type Family = { name: string; members: Guest[]; status: string }
const STATUS: Record<string, string> = { yes: 'Coming', pending: 'Not replied', no: 'Not coming', mixed: 'Some coming' }

/** "Who changed their RSVP?" The 6 PM dialog. Protected focus is the point here: a real interruption. */
export function RsvpDialog({ guests, onApply, onClose }: {
  guests: Guest[]; onApply: (ids: string[], rsvp: 'yes' | 'no', label: string) => void; onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [q, setQ] = useState('')
  const [family, setFamily] = useState<Family | null>(null)
  const [picked, setPicked] = useState<string[]>([])

  useEffect(() => { ref.current?.showModal() }, [])

  const families = useMemo(() => {
    const by = new Map<string, Guest[]>()
    guests.forEach(g => by.set(g.household, [...(by.get(g.household) ?? []), g]))
    return [...by].map(([name, members]) => {
      const s = new Set(members.map(m => m.rsvp))
      return { name, members, status: s.size > 1 ? 'mixed' : [...s][0] }
    })
  }, [guests])
  const shown = useMemo(() => {
    const f = q.toLowerCase().trim()
    const list = f ? families.filter(x => (x.name + ' ' + x.members.map(m => m.name).join(' ')).toLowerCase().includes(f))
      : families.filter(x => x.status === 'pending')
    return list.slice(0, 8)
  }, [q, families])

  const choose = (f: Family) => { setFamily(f); setPicked(f.members.map(m => m.id)) }
  const apply = (rsvp: 'yes' | 'no') => {
    const n = picked.length
    onApply(picked, rsvp, `${family!.name}: ${n} ${rsvp === 'yes' ? 'confirmed' : 'cancelled'}`)
  }

  return (
    <dialog ref={ref} className="rsvp" onClose={onClose} aria-labelledby="rsvp-h">
      <h2 id="rsvp-h" className="rsvp-title">Who changed their RSVP?</h2>
      {!family ? (
        <div key="find" className="rsvp-step">
          <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search a family or guest"
                 aria-label="Search a family or guest" className="rsvp-search" />
          <p className="small faint">{q ? 'Families matching your search' : 'Families who haven\'t replied yet'}</p>
          <ul className="rsvp-list">
            {shown.map(f => (
              <li key={f.name}><button onClick={() => choose(f)}>
                <span>{f.name}</span>
                <span className="small faint">{f.members.length} {f.members.length === 1 ? 'person' : 'people'} · {STATUS[f.status]}</span>
              </button></li>
            ))}
            {shown.length === 0 && <li className="small muted">No family matches “{q}”.</li>}
          </ul>
          <div className="cc-actions"><button className="btn btn-quiet" onClick={() => ref.current?.close()}>Cancel</button></div>
        </div>
      ) : (
        <div key="who" className="rsvp-step">
          <p className="muted">{family.name}</p>
          <fieldset className="rsvp-members">
            <legend className="small faint">Who is this about?</legend>
            {family.members.map(m => (
              <label key={m.id} className="check">
                <input type="checkbox" checked={picked.includes(m.id)}
                       onChange={e => setPicked(e.target.checked ? [...picked, m.id] : picked.filter(x => x !== m.id))} />
                {m.name} <span className="small faint">{[m.relation, STATUS[m.rsvp]].filter(Boolean).join(' · ')}</span>
              </label>
            ))}
          </fieldset>
          <p className="small muted">Re-planning keeps everyone else where they are and moves as few people as it can.</p>
          <div className="cc-actions">
            <button className="btn btn-primary" disabled={!picked.length} onClick={() => apply('yes')}>
              They're coming (+{picked.length})
            </button>
            <button className="btn" disabled={!picked.length} onClick={() => apply('no')}>They can't come</button>
            <button className="btn btn-quiet" onClick={() => setFamily(null)}>Back</button>
          </div>
        </div>
      )}
    </dialog>
  )
}

/** The diff strip: what the re-plan changed, each number highlights those dots. */
export function DiffStrip({ plan, label, onHighlight, onDone }: {
  plan: Plan; label: string | null; onHighlight: (ids: string[]) => void; onDone: () => void
}) {
  const d = plan.diff!
  const moved = d.moved.map(m => m[0])
  const broken = d.rules_broken
  return (
    <motion.div className="diff" role="status" initial={{ opacity: 0, y: -14, scale: 0.92, x: '-50%' }} animate={{ opacity: 1, y: 0, scale: 1, x: '-50%' }}
                transition={{ type: 'spring', stiffness: 420, damping: 22, delay: 1.15 }}>
      {label && <span className="diff-label">{label}</span>}
      <button className="diff-num" onClick={() => onHighlight(d.added)}><strong>{d.added.length}</strong> added</button>
      {d.removed.length > 0 && <span className="diff-num"><strong>{d.removed.length}</strong> removed</span>}
      <span aria-hidden="true">·</span>
      <button className="diff-num" onClick={() => onHighlight(moved)}><strong>{moved.length}</strong> moved</button>
      <span aria-hidden="true">·</span>
      <span className={`diff-num${broken ? ' diff-bad' : ''}`}><strong>{broken}</strong> rules broken</span>
      <button className="btn btn-quiet btn-xs" onClick={onDone}>Done</button>
    </motion.div>
  )
}
