import { AnimatePresence, motion } from 'motion/react'
import { useMemo, useState } from 'react'
import { api, type Draft, type Guest, type Parsed, type Plan, type SavedRule, type WeddingEvent } from './api'

const TYPES: Record<string, string> = {
  keep_apart: 'Keep apart',
  keep_together: 'Keep together',
  near_heater: 'Near a heater',
  away_from_speakers: 'Away from the speakers',
  near_stage: 'Near the stage',
  accessible: 'On the ramp path',
  at_table: 'At a table',
  table_reserved_for: 'Keep a table for…',
}

type Props = { ev: WeddingEvent; plan: Plan | null; onRules: (rules: SavedRule[]) => void; focused?: string | null; onFocus?: (id: string | null) => void }

export default function Rules({ ev, plan, onRules, focused, onFocus }: Props) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [card, setCard] = useState<Parsed | null>(null)
  const [aiOffline, setAiOffline] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [builder, setBuilder] = useState<Draft | null>(null)
  const [editingRule, setEditingRule] = useState<SavedRule | null>(null)

  const read = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!text.trim() || busy) return
    setBusy(true); setError(null); setCard(null)
    try {
      const out = await api.parseRule(ev.id, text)
      setAiOffline(!out.ai)
      if (out.error) setError(out.error)
      else setCard(out)
    } catch (err) { setError((err as Error).message) }
    setBusy(false)
  }
  const save = async (draft: Draft) => {
    let rules = await api.addRule(ev.id, draft)
    if (editingRule) rules = await api.deleteRule(ev.id, editingRule.id)   // an edit replaces the old rule
    onRules(rules)
    setCard(null); setBuilder(null); setEditingRule(null); setText('')
  }
  const edit = (r: SavedRule) => {
    setEditingRule(r); setCard(null)
    setBuilder({ type: r.type, hard: r.hard, strict: r.strict, side: r.side, tables: r.tables, source_text: r.source_text,
                 slots: r.guests.length ? [{ mention: 'chosen guests', kind: 'guest', candidates: [], selected: r.guests }] : [] })
  }

  return (
    <section className="block rules" aria-labelledby="rules-h">
      <div className="rules-head">
        <h3 id="rules-h">Family rules</h3>
        {aiOffline && <span className="badge-offline" title="Amazon Bedrock isn't reachable, so rules are read by simple word patterns.">
          <span aria-hidden="true" className="badge-dot" />AI offline, using basic parser</span>}
      </div>
      <form className="rule-input" onSubmit={read}>
        <label htmlFor="rule-text" className="sr-only">Type a rule in Hindi, English or Hinglish</label>
        <input id="rule-text" value={text} onChange={e => setText(e.target.value)} autoComplete="off"
               placeholder="Type a rule: Dadi heater ke paas" disabled={busy} />
        <button className="btn" disabled={busy || !text.trim()}>{busy ? 'Reading…' : 'Add rule'}</button>
      </form>
      {error && <p className="small rule-error" role="alert">{error}</p>}
      {card?.draft && !builder && (
        <ConfirmCard key={card.draft.source_text} ev={ev} parsed={card} onConfirm={save} onDiscard={() => setCard(null)}
                     onEdit={d => setBuilder(d)} />
      )}
      {builder && <Builder ev={ev} start={builder} onSave={save} onCancel={() => { setBuilder(null); setEditingRule(null) }} />}

      {ev.rules.length === 0 && !card && !builder && (
        <div className="examples">
          <p className="small muted">Try one of these, or type your own:</p>
          <div className="example-chips">
            {EXAMPLES.map(x => (
              <button key={x} type="button" className="example-chip" onClick={() => { setText(x); document.getElementById('rule-text')?.focus() }}>{x}</button>
            ))}
          </div>
        </div>
      )}

      {ev.rules.length > 0 && (
        <ul className="rule-list">
          <AnimatePresence initial={false}>
          {ev.rules.map(r => {
            const kept = plan?.rule_status?.[r.id]
            const proof = plan?.rule_proof?.[r.id]
            return (
              <motion.li key={r.id} layout className={focused === r.id ? 'is-focused' : undefined} initial={{ opacity: 0, y: 14, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                         exit={{ opacity: 0, x: 24, transition: { duration: 0.18 } }} transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}>
                <p>{r.text}</p>
                {kept !== undefined && (
                  <button className={`rule-proof ${kept ? 'kept' : 'broken'}`} aria-pressed={focused === r.id}
                          onClick={() => onFocus?.(focused === r.id ? null : r.id)}>
                    <span aria-hidden="true">{kept ? '✓' : '✗'}</span>
                    <span><strong>{kept ? 'Followed' : 'Not followed'}</strong>{proof ? ` · ${proof}` : ''}</span>
                    <span className="rule-proof-map">{focused === r.id ? 'Showing on the map' : 'Show on the map'}</span>
                  </button>
                )}
                <div className="rule-meta small">
                  <span className={r.hard ? 'chip chip-hard' : 'chip'}>{r.hard ? 'Must happen' : 'If possible'}</span>
                  <span className="rule-actions">
                  <button className="btn btn-quiet btn-xs" onClick={async () => onRules(await api.patchRule(ev.id, r.id, { hard: !r.hard }))}>
                    {r.hard ? 'Make it a preference' : 'Make it a must'}
                  </button>
                  <button className="btn btn-quiet btn-xs" onClick={() => edit(r)} aria-label={`Edit rule: ${r.text}`}>Edit</button>
                  <button className="btn btn-quiet btn-xs" onClick={async () => onRules(await api.deleteRule(ev.id, r.id))}
                          aria-label={`Remove rule: ${r.text}`}>Remove</button>
                  </span>
                </div>
              </motion.li>
            )
          })}
          </AnimatePresence>
        </ul>
      )}
      {!builder && !card && (
        <button className="btn btn-quiet btn-xs add-own" onClick={() => setBuilder(emptyDraft())}>Add a rule yourself</button>
      )}
    </section>
  )
}

// Examples the basic parser reads reliably on the demo wedding
const EXAMPLES = ['Dadi heater ke paas', 'Rakesh chacha aur Vinod mama alag', 'College friends ek saath']

const emptyDraft = (): Draft => ({ type: 'keep_apart', hard: true, strict: true, side: null, tables: [], slots: [], source_text: '' })

function ConfirmCard({ ev, parsed, onConfirm, onDiscard, onEdit }: {
  ev: WeddingEvent; parsed: Parsed; onConfirm: (d: Draft) => Promise<void>; onDiscard: () => void; onEdit: (d: Draft) => void
}) {
  const [draft, setDraft] = useState(parsed.draft!)
  const [view, setView] = useState({ summary: parsed.summary!, missing: parsed.missing! })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Ask only where the match is unsure; a sure match can still be changed.
  const [open, setOpen] = useState(() => parsed.draft!.slots.flatMap((s, i) => s.selected.length ? [] : [i]))

  const update = async (d: Draft) => {
    setDraft(d)
    try { setView(await api.previewRule(ev.id, d)) } catch (e) { setError((e as Error).message) }
  }
  const pick = (si: number, id: string) => {
    const slots = draft.slots.map((s, i) => i !== si ? s : {
      ...s, selected: s.kind === 'group'
        ? (s.selected.includes(id) ? s.selected.filter(x => x !== id) : [...s.selected, id])
        : [id],
    })
    update({ ...draft, slots })
  }
  const confirm = async () => {
    setSaving(true); setError(null)
    try { await onConfirm(draft) } catch (e) { setError((e as Error).message); setSaving(false) }
  }
  const ready = view.missing.length === 0

  return (
    <div className="confirm-card" role="group" aria-label="Rule to confirm">
      <p className="small muted">Here's what I understood:</p>
      <p className={`cc-summary${ready ? '' : ' cc-pending'}`}>{view.summary}</p>
      {draft.slots.map((s, si) => (s.kind === 'group' ? s.candidates.length > 1 : s.candidates.length > 1 && (open.includes(si))) && (
        <fieldset key={si} className="chips">
          <legend className="small">Which {titled(s.mention)}?</legend>
          {s.candidates.map(c => (
            <button key={c.id} type="button" className={`chip-pick${s.selected.includes(c.id) ? ' on' : ''}`}
                    aria-pressed={s.selected.includes(c.id)} onClick={() => pick(si, c.id)}>
              <span>{c.label}</span><span className="faint small">{c.detail}</span>
            </button>
          ))}
        </fieldset>
      ))}
      {draft.slots.some((s, i) => s.kind === 'guest' && s.candidates.length > 1 && !open.includes(i)) && (
        <button className="btn btn-quiet btn-xs change-who" onClick={() => setOpen(draft.slots.map((_, i) => i))}>
          Not the right person? Change
        </button>
      )}
      {view.missing.filter(m => !m.startsWith('Which')).map(m => <p key={m} className="small rule-error">{m}</p>)}
      <div className="cc-options">
        <div className="seg" role="radiogroup" aria-label="How strict">
          <button role="radio" aria-checked={draft.hard} className={draft.hard ? 'on' : ''} onClick={() => update({ ...draft, hard: true })}>Must happen</button>
          <button role="radio" aria-checked={!draft.hard} className={!draft.hard ? 'on' : ''} onClick={() => update({ ...draft, hard: false })}>If possible</button>
        </div>
        {draft.type === 'keep_apart' && (
          <label className="check small">
            <input type="checkbox" checked={draft.strict} onChange={e => update({ ...draft, strict: e.target.checked })} />
            Not at neighbouring tables either
          </label>
        )}
      </div>
      {error && <p className="small rule-error" role="alert">{error}</p>}
      <div className="cc-actions">
        <button className="btn btn-primary" onClick={confirm} disabled={!ready || saving}>{saving ? 'Saving…' : 'Confirm'}</button>
        <button className="btn" onClick={() => onEdit(draft)}>Edit</button>
        <button className="btn btn-quiet" onClick={onDiscard}>Discard</button>
      </div>
    </div>
  )
}

const titled = (s: string) => s.replace(/\b\w/g, c => c.toUpperCase())
const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, '')

function Builder({ ev, start, onSave, onCancel }: {
  ev: WeddingEvent; start: Draft; onSave: (d: Draft) => Promise<void>; onCancel: () => void
}) {
  const selectedIds = start.slots.flatMap(s => s.selected.flatMap(id =>
    id.startsWith('group:') ? s.candidates.find(c => c.id === id)?.members ?? [] : [id]))
  const [type, setType] = useState(start.type)
  const [people, setPeople] = useState<string[]>([...new Set(selectedIds)])
  const [table, setTable] = useState(start.tables[0] ?? '')
  const [side, setSide] = useState(start.side ?? '')
  const [hard, setHard] = useState(start.hard)
  const [strict, setStrict] = useState(start.strict)
  const [q, setQ] = useState('')
  const [error, setError] = useState<string | null>(null)
  const byId = useMemo(() => Object.fromEntries(ev.guests.map(g => [g.id, g])), [ev.guests])
  const hits = useMemo(() => {
    const f = fold(q).trim()
    if (f.length < 2) return [] as Guest[]
    return ev.guests.filter(g => !people.includes(g.id) && fold(`${g.name} ${g.relation} ${g.household}`).includes(f)).slice(0, 6)
  }, [q, ev.guests, people])
  const needTable = type === 'at_table' || type === 'table_reserved_for'

  const save = async () => {
    setError(null)
    const draft: Draft = {
      type, hard, strict: type === 'keep_apart' && strict, side: type === 'table_reserved_for' ? side || null : null,
      tables: needTable && table ? [table] : [], source_text: start.source_text,
      slots: people.length ? [{ mention: 'chosen guests', kind: 'guest', candidates: [], selected: people }] : [],
    }
    try { await onSave(draft) } catch (e) { setError((e as Error).message) }
  }

  return (
    <div className="confirm-card builder" role="group" aria-label="Rule builder">
      <label className="field">
        <span className="small muted">Kind of rule</span>
        <select value={type} onChange={e => setType(e.target.value)}>
          {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      <div className="field">
        <span className="small muted">Who</span>
        {people.length > 0 && (
          <div className="picked">
            {people.slice(0, 8).map(id => (
              <button key={id} type="button" className="chip-pick on" onClick={() => setPeople(people.filter(p => p !== id))}
                      aria-label={`Remove ${byId[id]?.name}`}>{byId[id]?.name} <span aria-hidden="true">×</span></button>
            ))}
            {people.length > 8 && <span className="small faint">and {people.length - 8} more</span>}
          </div>
        )}
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search a name, relation or family" aria-label="Search guests" />
        {hits.length > 0 && (
          <ul className="hits" role="listbox">
            {hits.map(g => (
              <li key={g.id}><button type="button" onClick={() => { setPeople([...people, g.id]); setQ('') }}>
                <span>{g.name}</span><span className="faint small">{[g.relation, g.side && `${g.side}'s side`].filter(Boolean).join(', ')}</span>
              </button></li>
            ))}
          </ul>
        )}
      </div>
      {needTable && (
        <label className="field">
          <span className="small muted">Table</span>
          <select value={table} onChange={e => setTable(e.target.value)}>
            <option value="">Choose a table</option>
            {ev.venue.tables.map(t => <option key={t.id} value={t.id}>Table {t.label}</option>)}
          </select>
        </label>
      )}
      {type === 'table_reserved_for' && (
        <label className="field">
          <span className="small muted">Kept for</span>
          <select value={side} onChange={e => setSide(e.target.value)}>
            <option value="">Only the people above</option>
            <option value="bride">The bride's side</option>
            <option value="groom">The groom's side</option>
          </select>
        </label>
      )}
      <div className="cc-options">
        <div className="seg" role="radiogroup" aria-label="How strict">
          <button role="radio" aria-checked={hard} className={hard ? 'on' : ''} onClick={() => setHard(true)}>Must happen</button>
          <button role="radio" aria-checked={!hard} className={!hard ? 'on' : ''} onClick={() => setHard(false)}>If possible</button>
        </div>
        {type === 'keep_apart' && (
          <label className="check small"><input type="checkbox" checked={strict} onChange={e => setStrict(e.target.checked)} />
            Not at neighbouring tables either</label>
        )}
      </div>
      {error && <p className="small rule-error" role="alert">{error}</p>}
      <div className="cc-actions">
        <button className="btn btn-primary" onClick={save}>Save rule</button>
        <button className="btn btn-quiet" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}
