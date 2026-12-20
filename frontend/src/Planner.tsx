import { animate, motion, useReducedMotion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, type Derived, type Guest, type MoveCheck, type Plan, type Run, type Venue, type WeddingEvent, type Weights } from './api'
import { DiffStrip, RsvpDialog } from './Rsvp'
import Rules from './Rules'
import { BrideGroom } from './components/BrideGroom'
import VenueMap, { FeatureIcon, SymbolMark, type Lens } from './VenueMap'
import { NEED_FILL } from './lib/needs'
import Toran from './components/Toran'
import DemoBar from './Demo'
import HowItWorks from './HowItWorks'
import Why from './Why'
import { familyLine } from './lib/names'
import { judge, targetFor, type ScoreKey } from './lib/scores'
import { chart } from './lib/exports'
import QRCode from 'qrcode'
import { flushSync } from 'react-dom'
import './planner.css'

export default function Planner({ eventId, play = false, onExit }: { eventId: string; play?: boolean; onExit: () => void }) {
  const [demo, setDemo] = useState(play)
  const [ev, setEv] = useState<WeddingEvent | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [run, setRun] = useState<Run | null>(null)
  const [editing, setEditing] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [stale, setStale] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [venueNotice, setVenueNotice] = useState<string | null>(null)
  const [why, setWhy] = useState<string | null>(null)
  const [lens, setLens] = useState<Lens>('warmth')
  const [how, setHow] = useState(false)
  const [printKind, setPrintKind] = useState<PrintKind | null>(null)
  const [poster, setPoster] = useState(false)
  const printAs = (k: PrintKind) => {
    addEventListener('afterprint', () => setPrintKind(null), { once: true })
    flushSync(() => setPrintKind(k))
    window.print()
  }
  const [focusRule, setFocusRule] = useState<string | null>(null)
  const [move, setMove] = useState<{ guest: string; table: string; check: MoveCheck | null; error: string | null } | null>(null)
  const [rsvpOpen, setRsvpOpen] = useState(false)
  const [diff, setDiff] = useState<{ label: string | null } | null>(null)
  const [highlight, setHighlight] = useState<Set<string>>(new Set())
  const [tab, setTab] = useState<'rules' | 'guests' | 'plans'>('rules')
  const [zoomTo, setZoomTo] = useState<{ id: string; n: number } | null>(null)
  const [sheet, setSheet] = useState(false)          // phone: is the bottom sheet pulled up?
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== '/' || (e.target as HTMLElement).closest('input, textarea, select')) return
      e.preventDefault(); setTab('guests'); setSheet(true)
      requestAnimationFrame(() => document.getElementById('guest-search')?.focus())
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])
  const rsvpLabel = useRef<string | null>(null)

  useEffect(() => { api.event(eventId).then(setEv).catch(e => setLoadError(e.message)) }, [eventId])

  // Poll the running plan; the server reports which workflow step it is on.
  useEffect(() => {
    if (run?.status !== 'running') return
    const t = setInterval(async () => {
      try {
        const r = await api.run(run.id)
        setRun(r)
        if (r.status === 'done') {
          if (r.plan?.status === 'ok') localStorage.setItem(GUIDE_KEY, 'done')   // the guide's job is done
          setEv(await api.event(eventId)); setStale(null)
          if (r.plan?.kind === 'replan' && r.plan.status === 'ok' && r.plan.diff) {
            setDiff({ label: rsvpLabel.current })
            setHighlight(new Set([...r.plan.diff.added, ...r.plan.diff.moved.map(m => m[0])]))
          }
        }
      } catch (e) { setRun({ ...run, status: 'error', error: (e as Error).message }) }
    }, 300)
    return () => clearInterval(t)
  }, [run, eventId])

  const guests = useMemo(() => Object.fromEntries((ev?.guests ?? []).map(g => [g.id, g])), [ev?.guests])

  if (loadError) return (
    <main className="planner-msg">
      <p className="notice notice-error" role="alert">{loadError}</p>
      <button className="btn" onClick={onExit}>Back to start</button>
    </main>
  )
  if (!ev) return <main className="planner-msg"><p className="muted">Opening the wedding…</p></main>

  const latest = ev.plans.at(-1) ?? null
  const okPlans = ev.plans.filter(p => p.status === 'ok')
  const plan = okPlans.at(-1) ?? null          // the map always shows the last plan that worked
  const prevPlan = okPlans.at(-2) ?? null
  const planning = run?.status === 'running'

  const startPlan = async (stable = false): Promise<Run | null> => {
    setSelected(null); setWhy(null); setDiff(null); setHighlight(new Set())
    if (!stable) rsvpLabel.current = null
    try { const r = await api.plan(ev.id, stable); setRun(r); return r } catch (e) {
      const r: Run = { id: '', step: '', status: 'error', error: (e as Error).message, plan: null }
      setRun(r); return r
    }
  }
  const applyRsvp = async (ids: string[], rsvp: 'yes' | 'no', label: string) => {
    setRsvpOpen(false)
    try {
      const r = await api.rsvp(ev.id, ids, rsvp)
      setEv({ ...ev, guests: r.guests })
      rsvpLabel.current = label
      await startPlan(true)
    } catch (e) { setRun({ id: '', step: '', status: 'error', error: (e as Error).message, plan: null }) }
  }
  const tryMove = async (guest: string, table: string) => {
    setWhy(null); setSelected(null); setSheet(true)
    setMove({ guest, table, check: null, error: null })
    try { const check = await api.checkMove(ev.id, guest, table); setMove(m => m && m.guest === guest && m.table === table ? { ...m, check } : m) }
    catch (e) { setMove(m => m && { ...m, error: (e as Error).message }) }
  }
  const keepHere = async () => {
    if (!move?.check) return
    try {
      const { locks } = await api.lock(ev.id, move.guest, move.table)
      setEv(e => e && { ...e, locks })
      const label = `${move.check.guest} moved to Table ${move.check.table}`
      setMove(null)
      rsvpLabel.current = label
      await startPlan(true)
      rsvpLabel.current = label
    } catch (e) { setMove(m => m && { ...m, error: (e as Error).message }) }
  }
  const unlock = async (gid: string) => {
    const { locks } = await api.lock(ev.id, gid, null)
    setEv(e => e && { ...e, locks })
    await startPlan(true)
  }
  const relax = async (action: string, ruleId?: string) => {
    if (action === 'unlock' && ruleId?.startsWith('lock:')) return unlock(ruleId.slice(5))
    if (!ruleId) return
    const rules = action === 'make_soft' ? await api.patchRule(ev.id, ruleId, { hard: false }) : await api.deleteRule(ev.id, ruleId)
    setEv({ ...ev, rules })
    await startPlan()
  }
  const changeVenue = async (venue: Venue) => {
    setEv({ ...ev, venue })
    setSaveError(null)
    try {
      const r = await api.putVenue(ev.id, venue)
      setEv(cur => cur && { ...cur, venue: r.venue, derived: r.derived })
      setVenueNotice(r.notice ?? null)
      if (plan) setStale('The venue changed. Plan again to use it.')
    } catch (e) { setSaveError((e as Error).message) }
  }

  return (
    <div className="planner">
      <header className="topbar">
        <button className="brand brand-btn" onClick={onExit} aria-label="Baithak, back to start">Baithak <span className="brand-hi" lang="hi">बैठक</span></button>
        <div className="topbar-title">
          <BrideGroom size={44} className="couple-phone" celebrate={plan?.version} />
          <h2>{ev.name}</h2>
          <span className="muted small">{guestLine(ev)}</span>
        </div>
        <div className="topbar-actions">
          <button className="btn btn-quiet" onClick={() => setHow(true)}>How it works</button>
          <button className="btn" onClick={() => setRsvpOpen(true)} disabled={planning || editing || !plan}
                  title={plan ? undefined : 'Plan seating first'}>RSVP change</button>
          <button className={`btn${editing ? ' btn-primary' : ''}`} aria-pressed={editing}
                  onClick={() => { setEditing(!editing); setSelected(null) }} disabled={planning}>
            {editing ? 'Done editing' : 'Edit venue'}
          </button>
        </div>
      </header>
      <Toran />
      {demo && (
        <DemoBar ev={ev} startPlan={startPlan}
                 onRules={rules => setEv(e => e && { ...e, rules })}
                 onGuests={(guests, label) => { setEv(e => e && { ...e, guests }); rsvpLabel.current = label }}
                 showWhy={id => { setWhy(id || null); setZoomTo({ id, n: Date.now() }); setSheet(!!id) }}
                 onDone={() => { setDemo(false); history.replaceState(null, '', `#/e/${ev.id}`) }} />
      )}

      <main className="workspace">
        <section className="map-wrap" aria-label="Venue map">
          <div className="lens-bar">
            <div className="lenses" role="radiogroup" aria-label="Show on the map">
              {LENSES.map(([id, label]) => (
                <button key={id} role="radio" aria-checked={lens === id} onClick={() => { setLens(id); setFocusRule(null) }}>
                  {lens === id && <motion.span layoutId="lens-pill" className="lens-pill" transition={{ type: 'spring', stiffness: 520, damping: 38 }} />}
                  <span className="lens-label">{label}</span>
                </button>
              ))}
            </div>
            <Legend lens={lens} held={Object.values(plan?.held ?? {}).reduce((a, b) => a + b, 0)} />
          </div>
          <VenueMap lens={lens} focusRule={focusRule} zoomTo={zoomTo} venue={ev.venue} derived={ev.derived} plan={plan} prevPlan={prevPlan} guests={guests} editing={editing} rules={ev.rules}
                    highlight={highlight} selectedGuest={why ?? undefined} onSelectGuest={id => { setWhy(id); setSheet(true) }}
                    selectedTable={selected} onSelectTable={id => { setSelected(id); setWhy(null); if (id) setSheet(true) }} onVenueChange={changeVenue}
                    onMoveGuest={plan && !planning ? tryMove : undefined} />
          {diff && plan?.diff && plan.kind === 'replan' && (
            <DiffStrip plan={plan} label={diff.label} onHighlight={ids => setHighlight(new Set(ids))}
                       onDone={() => { setDiff(null); setHighlight(new Set()) }} />
          )}
          {saveError && <p className="map-toast notice notice-error" role="alert">{saveError}</p>}
          {venueNotice && !saveError && <p className="map-toast notice" role="status">{venueNotice}</p>}
        </section>

        <aside className={`panel${sheet ? ' sheet-open' : ''}`}>
          <button className="sheet-handle" aria-expanded={sheet} onClick={() => setSheet(!sheet)}>
            <span aria-hidden="true" className="sheet-grip" />
            {sheet ? 'Show the map' : plan ? `${Object.keys(plan.seats).length} seated · rules and story` : 'Rules and goals'}
          </button>
          <div className="panel-scroll">
            {move
              ? <MoveCard move={move} locked={Object.keys(ev.locks ?? {}).length} onKeep={keepHere} onCancel={() => { setMove(null); setSheet(false) }} />
              : why && plan && guests[why]
              ? <Why key={`${why}:${plan.version}`} eventId={ev.id} guest={guests[why]} plan={plan}
                     onClose={() => setWhy(null)} onTable={id => { setWhy(null); setSelected(id) }} />
              : selected && plan?.status === 'ok'
              ? <TableDetail id={selected} ev={ev} plan={plan} guests={guests} derived={ev.derived} onClose={() => setSelected(null)}
                             onWhy={id => setWhy(id)} />
              : <>
                  {plan ? <PlanSummary plan={plan} ev={ev} /> : <FirstRun ev={ev} guide={!demo} onPlan={() => startPlan()}
                                                   onRule={() => { setTab('rules'); setSheet(true); requestAnimationFrame(() => document.getElementById('rule-text')?.focus()) }} />}
                  <details className="targets">
                    <summary>What matters most <span className="faint">sets the targets above</span></summary>
                    <Goals ev={ev} onChange={w => { setEv({ ...ev, weights: w }); if (plan) setStale('Goals changed. Plan again to apply them.') }} />
                    <HoldLate ev={ev} onChange={on => { setEv({ ...ev, hold_late: on }); if (plan) setStale('Plan again to hold the seats.') }} />
                  </details>
                  <SeatCheck ev={ev} />
                  <div className="tabs" role="tablist" aria-label="Panel">
                    {([['rules', 'Rules'], ['guests', 'Guests'], ['plans', 'Plans']] as const).map(([id, label]) => (
                      <button key={id} role="tab" id={`tab-${id}`} aria-controls={`tp-${id}`} aria-selected={tab === id} onClick={() => setTab(id)}>
                        {tab === id && <motion.span layoutId="tab-pill" className="tab-pill" transition={{ type: 'spring', stiffness: 520, damping: 38 }} />}
                        <span className="tab-label">{label}{id === 'rules' && ev.rules.length > 0 && <span className="tab-count">{ev.rules.length}</span>}</span>
                      </button>
                    ))}
                  </div>
                  <div role="tabpanel" id={`tp-${tab}`} aria-labelledby={`tab-${tab}`} className="tabpanel">
                    {tab === 'rules'
                      ? <Rules ev={ev} plan={plan} focused={focusRule} onFocus={id => { setFocusRule(id); if (id) setLens('rules') }} onRules={rules => {
                          setEv({ ...ev, rules })
                          if (plan) setStale('Rules changed. Plan again to apply them.')
                        }} />
                      : tab === 'guests'
                      ? <GuestSearch ev={ev} onPick={id => { setWhy(id); setZoomTo({ id, n: Date.now() }) }} />
                      : <PlanHistory ev={ev} plan={plan} onPrint={printAs} onPoster={() => setPoster(true)} />}
                  </div>
                </>}
          </div>
          <footer className="panel-foot">
            {planning || run?.status === 'error'
              ? <Progress ev={ev} run={run!} onRetry={() => startPlan()} onDismiss={() => setRun(null)} />
              : null}
            {planning ? <PlanButtonBusy ev={ev} run={run!} />
              : run?.status === 'error' ? null
              : <>
                  {latest && latest.status !== 'ok' && <ConflictCard plan={latest} onRelax={relax} />}
                  {stale && <p className="small muted stale">{stale}</p>}
                  <button className="btn btn-primary btn-lg plan-btn" onClick={() => startPlan()} disabled={editing}>
                    {plan ? 'Plan seating again' : 'Plan seating'}
                  </button>
                  {editing && <p className="small faint">Finish editing the venue to plan.</p>}
                </>}
          </footer>
        </aside>
      </main>
      <HowItWorks ev={ev} run={run} open={how} onClose={() => setHow(false)} />
      <PosterDialog ev={ev} open={poster} onClose={() => setPoster(false)} onPrint={() => printAs('poster')} />
      {printKind && <Printout kind={printKind} ev={ev} plan={plan} guests={guests} />}
      {rsvpOpen && <RsvpDialog guests={ev.guests} onApply={applyRsvp} onClose={() => setRsvpOpen(false)} />}
    </div>
  )
}

function ConflictCard({ plan, onRelax }: { plan: Plan; onRelax: (action: string, ruleId?: string) => void }) {
  return (
    <section className="conflict" role="alert">
      <h2>{plan.conflicts.length > 1 ? `${plan.message}:` : plan.message}</h2>
      {plan.conflicts.length > 0 ? (
        <ul className="conflict-list">
          {plan.conflicts.map(c => (
            <li key={c.key}>
              <p>{c.text}</p>
              <div className="row-gap">
                {c.relax.map(x => (
                  <button key={x.action} className="btn btn-xs" onClick={() => onRelax(x.action, c.key)}>{x.label}</button>
                ))}
                {c.relax.length === 0 && <span className="small conflict-fixed">This one can't be relaxed.</span>}
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="small">The map still shows your last plan that worked.</p>}
      <p className="small conflict-foot">Pick one fix and the plan runs again. Your last plan stays on the map until then.</p>
    </section>
  )
}

function guestLine(ev: WeddingEvent) {
  const coming = ev.guests.filter(g => g.rsvp === 'yes')
  const waiting = ev.guests.filter(g => g.rsvp === 'pending').length
  return `${coming.length} coming · ${new Set(coming.map(g => g.household)).size} families · ${waiting} not replied`
}

function SeatCheck({ ev }: { ev: WeddingEvent }) {
  const seats = ev.guests.filter(g => g.rsvp === 'yes')
    .reduce((n, g) => n + g.party_size + (g.tags.includes('wheelchair') ? 1 : 0), 0)
  const short = seats - ev.venue.tables.reduce((n, t) => n + t.capacity, 0)
  if (short <= 0) return null
  return <p className="notice notice-error small" role="alert">{seats} seats needed: that's {short} more than the venue has. Add tables in Edit venue.</p>
}

const GOALS: { key: keyof Weights; label: string; min?: number; ends?: [string, string] }[] = [
  { key: 'warmth', label: 'Elders and babies near the heaters' },
  { key: 'quiet', label: 'Elders away from the speakers' },
  { key: 'groups', label: 'Friends and same-language guests together' },
  { key: 'vip_stage', label: 'Parents and grandparents near the stage' },
  { key: 'elder_stage', label: 'Elders in the front rows, to see the pheras' },
  { key: 'washroom', label: 'Elders, wheelchair users and parents of babies near the washrooms' },
  { key: 'buffet_calm', label: 'Elders, babies and hearing support away from the buffet queue' },
  { key: 'side_mix', label: "Bride's and groom's sides", min: -10, ends: ['Keep apart', 'Mix them'] },
]

function Goals({ ev, onChange }: { ev: WeddingEvent; onChange: (w: Weights) => void }) {
  const [w, setW] = useState(ev.weights)
  const timer = useRef<number>(0)
  const set = (k: keyof Weights, n: number) => {
    const next = { ...w, [k]: n }
    setW(next)
    onChange(next)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => api.putWeights(ev.id, next).catch(() => {}), 300)
  }
  return (
    <section className="block">
      <h3>What matters most</h3>
      {GOALS.map(g => (
        <label key={g.key} className="goal">
          <span>{g.label}</span>
          <input type="range" min={g.min ?? 0} max={10} step={1} value={w[g.key]}
                 onChange={e => set(g.key, +e.target.value)}
                 aria-valuetext={g.ends ? (w[g.key] < 0 ? g.ends[0] : w[g.key] > 0 ? g.ends[1] : 'No preference') : `${w[g.key]} of 10`} />
          <span className="goal-ends faint">
            <span>{g.ends?.[0] ?? 'Less'}</span><span>{g.ends ? 'No preference' : ''}</span><span>{g.ends?.[1] ?? 'More'}</span>
          </span>
        </label>
      ))}
    </section>
  )
}

/** Option: keep a block of seats by the main entrance for guests who haven't replied. */
function HoldLate({ ev, onChange }: { ev: WeddingEvent; onChange: (on: boolean) => void }) {
  const pending = ev.guests.filter(g => g.rsvp === 'pending').reduce((n, g) => n + g.party_size, 0)
  if (!pending) return null
  return (
    <label className="check hold-late">
      <input type="checkbox" checked={!!ev.hold_late}
             onChange={async e => { const on = e.target.checked; onChange(on); await api.holdLate(ev.id, on).catch(() => onChange(!on)) }} />
      <span>Hold the free seats for the {pending} guests who haven&apos;t replied, together by the main entrance
        <span className="faint small"> (their reply then moves nobody)</span></span>
    </label>
  )
}

/** "Where is Sharma uncle?": search by name, typos and Hindi spellings forgiven. Press / to jump here. */
function GuestSearch({ ev, onPick }: { ev: WeddingEvent; onPick: (id: string) => void }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Awaited<ReturnType<typeof api.search>> | null>(null)
  useEffect(() => {
    if (!q.trim()) return
    const t = setTimeout(() => api.search(ev.id, q).then(setHits).catch(() => setHits([])), 180)
    return () => clearTimeout(t)
  }, [q, ev.id])
  return (
    <section className="block guest-search">
      <label htmlFor="guest-search" className="small muted">Find a guest <kbd>/</kbd></label>
      <input id="guest-search" type="search" className="rsvp-search" placeholder="Where is Sharma uncle?" value={q}
             onFocus={e => e.currentTarget.closest("section")?.scrollIntoView({ block: "start", behavior: "smooth" })}
             autoComplete="off" onChange={e => { setQ(e.target.value); if (!e.target.value.trim()) setHits(null) }} />
      {hits && hits.length === 0 && <p className="small muted">Nobody by that name. Try a first name or a surname.</p>}
      {hits && hits.length > 0 && (
        <ul className="search-hits">
          {hits.map(h => (
            <li key={h.id}><button onClick={() => onPick(h.id)} disabled={!h.table}>
              <span className="sl-name">{h.name}</span>
              <span className="small faint">{h.detail}</span>
              <span className="hit-table">{h.table ? `Table ${h.table}` : 'Not seated yet'}</span>
            </button></li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Every plan so far: when, what triggered it, and how it scored. */
/** Drag result: which hard rules the move would break, checked by the server before anything is saved. */
function MoveCard({ move, locked, onKeep, onCancel }: {
  move: { check: MoveCheck | null; error: string | null }; locked: number; onKeep: () => void; onCancel: () => void
}) {
  const c = move.check
  return (
    <section className="move-card block" aria-live="polite">
      {move.error ? <p className="notice notice-error" role="alert">{move.error}</p>
        : !c ? <p className="muted">Checking the rules…</p> : (
          <>
            <h3>Move {c.guest} to Table {c.table}?</h3>
            {c.broken.length
              ? <><p className="move-bad small">This breaks {c.broken.length === 1 ? 'a rule' : `${c.broken.length} rules`}:</p>
                  <ul className="small">{c.broken.map(b => <li key={b}>{b}</li>)}</ul></>
              : <p className="move-ok small">✓ No rule is broken.</p>}
            {c.full && <p className="small muted">Table {c.table} is full, so the next plan will move someone else to make room.</p>}
            <p className="small muted">“Keep here” locks {c.guest.split(' ')[0]} to Table {c.table} (their family stays with them) and plans again, moving as few people as it can.
              {c.broken.length ? ' If the rules can’t all hold, you’ll see which ones and can unlock.' : ''}</p>
            <div className="row-gap">
              <button className="btn btn-primary" onClick={onKeep}>Keep here</button>
              <button className="btn" onClick={onCancel}>Cancel</button>
            </div>
          </>
        )}
      {locked > 0 && <p className="small faint">{locked} guest{locked > 1 ? 's' : ''} locked so far.</p>}
    </section>
  )
}

function PlanHistory({ ev, plan, onPrint, onPoster }: { ev: WeddingEvent; plan: Plan | null; onPrint: (k: PrintKind) => void; onPoster: () => void }) {
  const [csvError, setCsvError] = useState<string | null>(null)
  if (!ev.plans.length) return <p className="small muted block">No plans yet. Your plans will be listed here as you make them.</p>
  const download = async () => {
    setCsvError(null)
    try {
      const url = URL.createObjectURL(new Blob([await api.exportCsv(ev.id)], { type: 'text/csv;charset=utf-8' }))
      Object.assign(document.createElement('a'), { href: url, download: `${ev.name} - caterer.csv` }).click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) {
      setCsvError((e as Error).message)
    }
  }
  return (
    <>
    {plan?.status === 'ok' && (
      <div className="exports block">
        <p className="small muted">For the venue team, the caterer and the guests, from plan {plan.version}:</p>
        <div className="export-btns">
          <button className="btn" onClick={onPoster}>Guest finder QR</button>
          <button className="btn" onClick={() => onPrint('chart')}>Print seating chart</button>
          <button className="btn" onClick={() => onPrint('cards')}>Print table cards</button>
          <button className="btn" onClick={download}>Caterer CSV</button>
        </div>
        {csvError && <p className="small error" role="alert">{csvError}</p>}
      </div>
    )}
    <ol className="plan-history block">
      {[...ev.plans].reverse().map(p => {
        const d = p.diff
        const why = p.kind === 'replan' && d ? `RSVP change: ${d.added.length} added, ${d.moved.length} moved` : p.version === 1 ? 'First plan' : 'Planned again'
        const time = p.created_at ? new Date(p.created_at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''
        return (
          <li key={p.version}>
            <p><strong>Plan {p.version}</strong> <span className="faint small">{time}</span></p>
            <p className="small muted">{p.status === 'ok' ? why : `Not found: ${p.message}`}</p>
            {p.status === 'ok' && <p className="small">{p.rules_satisfied[0]}/{p.rules_satisfied[1]} rules kept · warmer half {p.scores.fairness}% · sides mixed {p.scores.side_mix}%</p>}
          </li>
        )
      })}
    </ol>
    </>
  )
}

type PrintKind = 'chart' | 'cards' | 'poster'

const finderUrl = (ev: WeddingEvent) => `${location.origin}${location.pathname}#/find/${ev.token}`

/** What the browser prints (Save as PDF works too). Mounted only while printing. */
function Printout({ kind, ev, plan, guests }: { kind: PrintKind; ev: WeddingEvent; plan: Plan | null; guests: Record<string, Guest> }) {
  if (kind === 'poster') return <section className="print-now"><Poster ev={ev} /></section>
  if (!plan || plan.status !== 'ok') return null
  const tables = chart(plan, ev.venue, guests)
  if (kind === 'cards') return (
    <section className="print-now print-cards">
      {tables.map(t => (
        <article key={t.label} className="tcard">
          <p className="tcard-wed">{ev.name}</p>
          <h2>Table {t.label}</h2>
          <ul>{t.people.map(g => <li key={g.id}>{g.name}</li>)}</ul>
        </article>
      ))}
    </section>
  )
  return (
    <section className="print-now print-chart">
      <h1>{ev.name} · seating chart</h1>
      <p>Plan {plan.version} · {Object.keys(plan.seats).length} guests</p>
      <div className="pc-grid">
        {tables.map(t => (
          <div key={t.label} className="pc-table">
            <h2>Table {t.label}</h2>
            <ol>{t.people.map(g => <li key={g.id}>{g.name}{g.tags.includes('wheelchair') ? ' (wheelchair)' : ''}</li>)}</ol>
          </div>
        ))}
      </div>
    </section>
  )
}

/** The entrance poster: scan, type your name, see your table. */
function Poster({ ev }: { ev: WeddingEvent }) {
  const url = finderUrl(ev)
  const [svg, setSvg] = useState('')
  useEffect(() => { QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }).then(setSvg) }, [url])
  return (
    <div className="poster">
      <p className="poster-wed">{ev.name}</p>
      <h2 lang="hi">अपनी मेज़ खोजें</h2>
      <p className="poster-en">Find your table</p>
      <div className="poster-qr" role="img" aria-label="QR code for the guest finder" dangerouslySetInnerHTML={{ __html: svg }} />
      <p className="poster-how">Scan with your phone camera and type your name.<br /><span lang="hi">फ़ोन कैमरे से स्कैन करें और अपना नाम लिखें।</span></p>
      <p className="poster-url">{url}</p>
    </div>
  )
}

function PosterDialog({ ev, open, onClose, onPrint }: { ev: WeddingEvent; open: boolean; onClose: () => void; onPrint: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (open) ref.current?.showModal(); else ref.current?.close() }, [open])
  const local = ['localhost', '127.0.0.1'].includes(location.hostname)
  return (
    <dialog ref={ref} className="how poster-dlg" onClose={onClose} aria-labelledby="poster-title">
      <div className="how-head">
        <h2 id="poster-title">Guest finder poster</h2>
        <button className="btn btn-quiet" onClick={onClose}>Close</button>
      </div>
      {open && <Poster ev={ev} />}
      {local && <p className="notice small">This copy runs on this computer, so the QR link only opens here. Once the app is deployed, it opens on any phone.</p>}
      <div className="export-btns">
        <button className="btn btn-primary" onClick={onPrint}>Print poster</button>
        <a className="btn" href={finderUrl(ev)} target="_blank" rel="noopener">Open the finder</a>
      </div>
    </dialog>
  )
}

function PlanSummary({ plan, ev }: { plan: Plan; ev: WeddingEvent }) {
  if (plan.status !== 'ok') return (
    <section className="block notice notice-error" role="alert">
      <h2>No plan yet</h2>
      <p>{plan.message}</p>
      {plan.conflicts.map(c => <p key={c.key} className="small">· {c.text}</p>)}
    </section>
  )
  const seated = Object.keys(plan.seats).length
  const free = ev.venue.tables.filter(t => !(plan.tables[t.id]?.length)).length
  const s = plan.scores
  const rows: [ScoreKey, string][] = [
    ['fairness', 'Elders and babies in the warmer half'],
    ['quiet', 'Elders away from the speakers'],
    ['groups', 'Friends sitting with a friend'],
    ['side_mix', 'Tables mixing both sides'],
  ]
  const [kept, total] = plan.rules_satisfied
  return (
    <motion.section key={plan.version} className="result" aria-label={`Plan ${plan.version}`}
                    initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}>
      <div className="result-head">
        <p className="result-big"><CountUp value={seated} /> guests seated</p>
        {total > 0 && <span className={`pill ${kept === total ? 'pill-ok' : 'pill-bad'}`}>{kept}/{total} rules kept</span>}
      </div>
      <p className="small muted">Plan {plan.version}{free ? ` · ${free} tables free` : ''} · found in {(plan.solve_ms / 1000).toFixed(1)} s</p>
      {plan.basic_plan && <p className="notice" role="status">{plan.message || 'Basic plan: all hard rules are met, but seating preferences were not optimized. Try Plan seating again.'}</p>}
      <dl className="meters">
        {rows.map(([key, label]) => {
          const v = s[key], t = targetFor(key, ev.weights), j = judge(key, v, t)
          return (
            <div key={key} className={`score s-${j.status}`}>
              <dt>{label}</dt>
              <dd><span className="meter" aria-hidden="true">
                <motion.i style={{ width: `${v}%`, originX: 0 }} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }}
                          transition={{ type: 'spring', stiffness: 120, damping: 18, delay: 0.25 }} />
                <b className="tick" style={{ left: `${Math.min(100, t)}%` }} />
              </span>{v}%</dd>
              <p className="score-note">Target ~{Math.round(t)}% · <span>{j.words}</span></p>
            </div>
          )
        })}
      </dl>
      {(plan.story?.length ?? 0) > 0 && (
        <div className="story">
          <h3>Story of this plan</h3>
          <ul>
            {plan.story!.map((line, i) => (
              <motion.li key={line} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}
                         transition={{ duration: 0.3, delay: 0.5 + i * 0.08, ease: [0.16, 1, 0.3, 1] }}>{line}</motion.li>
            ))}
          </ul>
        </div>
      )}
    </motion.section>
  )
}

/** Counts up to a new value; reduced motion shows it straight away. */
function CountUp({ value }: { value: number }) {
  const el = useRef<HTMLElement>(null)
  const from = useRef(0)
  const reduce = useReducedMotion()
  useEffect(() => {
    const start = from.current
    from.current = value
    if (!el.current || reduce) return
    const c = animate(start, value, { duration: 1.1, ease: [0.16, 1, 0.3, 1], onUpdate: n => { el.current!.textContent = String(Math.round(n)) } })
    return () => c.stop()
  }, [value, reduce])
  return <strong ref={el}>{value}</strong>
}

const GUIDE_KEY = 'baithak.guide'

function FirstRun({ ev, guide, onRule, onPlan }: { ev: WeddingEvent; guide: boolean; onRule: () => void; onPlan: () => void }) {
  const coming = ev.guests.filter(g => g.rsvp === 'yes').length
  const [show, setShow] = useState(() => guide && localStorage.getItem(GUIDE_KEY) !== 'done')
  const steps = [
    { title: 'Add guests', done: coming > 0, text: coming > 0 ? `${coming} guests are in.` : 'Go back and upload your list, or try the demo wedding.' },
    { title: 'Type a rule', done: ev.rules.length > 0, text: ev.rules.length ? `${ev.rules.length} rule${ev.rules.length > 1 ? 's' : ''} added.` : 'In your own words, like “Dadi heater ke paas”.', act: 'Type one', on: onRule },
    { title: 'Plan seating', done: ev.plans.length > 0, text: 'Seats everyone and explains each seat.', act: 'Plan now', on: onPlan },
  ]
  const next = steps.findIndex(x => !x.done)
  return (
    <section className="result result-empty">
      <p className="result-big"><strong>{coming}</strong> guests to seat</p>
      {show ? (
        <div className="guide">
          <ol>
            {steps.map((x, i) => (
              <li key={x.title} className={x.done ? 'g-done' : i === next ? 'g-next' : ''}>
                <span className="g-num" aria-hidden="true">{x.done ? '✓' : i + 1}</span>
                <div><strong>{x.title}</strong><p className="small muted">{x.text}</p></div>
                {x.act && i === next && <button className="btn btn-xs" onClick={x.on}>{x.act}</button>}
              </li>
            ))}
          </ol>
          <button className="btn btn-quiet btn-xs" onClick={() => { localStorage.setItem(GUIDE_KEY, 'done'); setShow(false) }}>Hide this guide</button>
        </div>
      ) : <p className="small muted">Add the family's rules below, or plan straight away. Every guest gets a reason for their seat.</p>}
    </section>
  )
}

function TableDetail({ id, ev, plan, guests, derived, onClose, onWhy }: {
  id: string; ev: WeddingEvent; plan: Plan; guests: Record<string, Guest>; derived: Derived; onClose: () => void
  onWhy: (id: string) => void
}) {
  const t = ev.venue.tables.find(x => x.id === id)!
  const s = derived.tables[id]
  const list = (plan.tables[id] ?? []).map(g => guests[g]).filter(Boolean)
  const facts = [`Warmth ${Math.round(s.warmth)}/10${s.warm ? ', near a heater' : s.cold ? ', draughty' : ''}`]
  if (s.accessible && list.some(g => g.tags.includes('wheelchair'))) facts.push('On the ramp path, for the wheelchair')
  facts.push(s.noise > 5 ? 'Close to a speaker' : 'Away from the speakers')
  const families = new Map<string, string[]>()
  for (const g of list) families.set(g.household, [...(families.get(g.household) ?? []), g.name])
  const special = list.some(g => (g.age !== null && (g.age >= 75 || g.age <= 1)) || g.tags.includes('wheelchair') || g.tags.includes('hearing_impaired'))
    || list.some(g => plan.reasons[g.id]?.some(r => r.code === 'RULE' || r.code === 'APART_FROM'))
  return (
    <section className="block table-detail">
      <div className="td-head">
        <h2 className="td-title">Table {t.label}</h2>
        <button className="btn btn-quiet" onClick={onClose}>Close</button>
      </div>
      <p className="small muted">{facts.join(' · ')}</p>
      {list.length > 0 && (
        <ul className="td-fams">
          {[...families].map(([h, names]) => <li key={h}>{familyLine(h, names)}</li>)}
        </ul>
      )}
      {list.length > 0 && !special && <p className="small faint">Seated with family; no special needs at this table.</p>}
      {(plan.held?.[id] ?? 0) > 0 && <p className="small held-note">{plan.held![id]} seats held for late RSVPs</p>}
      {list.length === 0
        ? <p className="muted">Nobody here in this plan.</p>
        : <ol className="seat-list">
            {list.map(g => (
              <li key={g.id}><button className="sl-row" onClick={() => onWhy(g.id)}
                                     aria-label={`${g.name}: why here?`}>
                <span className={`swatch side-${g.side || 'none'}`} aria-hidden="true" />
                <span className="sl-name">{g.name}</span>
                <span className="sl-meta faint small">
                  {[g.relation, g.age !== null && (g.age <= 1 ? 'baby' : g.age >= 70 ? `${g.age}` : ''),
                    g.tags.includes('wheelchair') && 'wheelchair', g.tags.includes('hearing_impaired') && 'hard of hearing']
                    .filter(Boolean).join(' · ')}
                </span>
              </button></li>
            ))}
          </ol>}
    </section>
  )
}

/** The Plan button while the workflow runs: the real current step, and a bar of all steps. */
function PlanButtonBusy({ ev, run }: { ev: WeddingEvent; run: Run }) {
  const at = Math.max(0, ev.steps.findIndex(s => s.id === run.step))
  return (
    <button className="btn btn-primary btn-lg plan-btn plan-busy" disabled aria-live="polite">
      <motion.span key={run.step} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
        {ev.steps[at]?.label ?? 'Planning'}…
      </motion.span>
      <span className="busy-bar" aria-hidden="true">
        {ev.steps.map((s, i) => <span key={s.id} className={i < at ? 'done' : i === at ? 'now' : ''} />)}
      </span>
    </button>
  )
}

function Progress({ ev, run, onRetry, onDismiss }: { ev: WeddingEvent; run: Run; onRetry: () => void; onDismiss: () => void }) {
  if (run.status === 'error') return (
    <div className="notice notice-error" role="alert">
      <p>{run.error}</p>
      <div className="row-gap">
        <button className="btn" onClick={onRetry}>Try again</button>
        <button className="btn btn-quiet" onClick={onDismiss}>Dismiss</button>
      </div>
    </div>
  )
  const at = ev.steps.findIndex(s => s.id === run.step)
  return (
    <ol className="steps" aria-live="polite" aria-label="Planning">
      {ev.steps.map((s, i) => (
        <li key={s.id} className={i < at ? 'done' : i === at ? 'now' : ''}>
          <span className="step-mark" aria-hidden="true" />{s.label}
          {i === at && <span className="sr-only"> (in progress)</span>}
        </li>
      ))}
    </ol>
  )
}

const LENSES: [Lens, string][] = [['warmth', 'Warmth'], ['sides', 'Sides'], ['needs', 'Needs'], ['rules', 'Rules']]

/** The key for the active lens only, with the same icons the map uses, plus the venue features. */
function Legend({ lens, held }: { lens: Lens; held: number }) {
  const sym = (k: string) => (
    <svg viewBox="0 0 1 1" className="lg lg-sym" aria-hidden="true"><circle cx=".5" cy=".5" r=".5" fill={NEED_FILL[k]} /><SymbolMark sym={k} /></svg>
  )
  const feat = (kind: string, color: string) => (
    <svg viewBox="-12 -12 24 24" className="lg lg-feat" aria-hidden="true"><circle r="12" fill={color} /><g transform="scale(0.62)"><FeatureIcon kind={kind} /></g></svg>
  )
  const items: Record<Lens, React.ReactNode> = {
    warmth: <><li><span className="lg lg-warm" />Warm, near a heater</li><li><span className="lg lg-cold" />Cold, draughty</li>
      <li><span className="lg lg-ring" />Table ring: warm to cold</li></>,
    sides: <><li><span className="lg lg-dot side-bride" />Bride's side</li><li><span className="lg lg-dot side-groom" />Groom's side</li></>,
    needs: <><li>{sym('elder')}Elder 75+</li><li>{sym('infant')}Baby</li><li>{sym('wheelchair')}Wheelchair</li><li>{sym('hearing')}Hearing support</li></>,
    rules: <><li><span className="lg lg-dot lg-member" />In one of your rules</li><li><span className="lg lg-apart" />Kept apart</li></>,
  }
  return (
    <ul className="legend" aria-label="Map key">
      {items[lens]}
      <li className="lg-sep" aria-hidden="true" />
      <li>{feat('heater', '#d97706')}Heater</li><li>{feat('speaker', '#55606e')}Speaker</li>
      <li>{feat('entrance', '#3f6f96')}Entrance</li><li>{feat('washroom', '#7c6f64')}Washrooms</li><li>{feat('buffet', '#7c6f64')}Buffet</li>
      {held > 0 && <li><span className="lg lg-held" />Held for late RSVPs ({held})</li>}
    </ul>
  )
}
