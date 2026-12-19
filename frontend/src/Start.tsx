import { useEffect, useRef, useState } from 'react'
import { api, type Derived, type ImportResult, type Venue } from './api'
import VenueMap from './VenueMap'
import Toran from './components/Toran'
import './start.css'

export default function Start({ onOpen }: { onOpen: (id: string, play?: boolean) => void }) {
  const [busy, setBusy] = useState<'demo' | 'upload' | 'play' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [backdrop, setBackdrop] = useState<{ venue: Venue; derived: Derived } | null>(null)
  const file = useRef<HTMLInputElement>(null)

  useEffect(() => { api.demoVenue().then(setBackdrop).catch(() => {}) }, [])

  const demo = async () => {
    setBusy('demo'); setError(null)
    try { onOpen((await api.demo()).id) } catch (e) { setError((e as Error).message); setBusy(null) }
  }
  const play = async () => {
    setBusy('play'); setError(null)
    try { onOpen((await api.demo(true)).id, true) } catch (e) { setError((e as Error).message); setBusy(null) }
  }
  const upload = async (f: File) => {
    setBusy('upload'); setError(null); setResult(null)
    try {
      const r = await api.upload(f)
      if (r.event && !r.errors.length && !r.warnings.length) return onOpen(r.event.id)
      setResult(r)
    } catch (e) { setError((e as Error).message) }
    setBusy(null)
  }

  return (
    <main className="start">
      <div className="start-map" aria-hidden="true">
        {backdrop && <VenueMap venue={backdrop.venue} derived={backdrop.derived} dim />}
      </div>
      <Toran className="start-toran" />
      <p className="brand start-brand">Baithak <span className="brand-hi" lang="hi">बैठक</span></p>
      <section className="start-copy">
        <h1>Seat everyone <em>warm.</em></h1>
        <p className="start-hi" lang="hi">हर मेहमान की गरम, सही जगह।</p>
        <p className="lede">
          Turn your guest list and family rules into a seating plan for a winter wedding. Elders and babies by
          the heaters, feuding uncles apart, wheelchairs on the ramp, and a new plan in seconds when someone
          confirms at 6 PM.
        </p>
        <div className="start-actions">
          <button className="btn btn-primary btn-lg" onClick={demo} disabled={!!busy}>
            {busy === 'demo' ? 'Opening the demo wedding…' : 'Try the demo wedding'}
          </button>
          <button className="btn btn-lg" onClick={() => file.current?.click()} disabled={!!busy}>
            {busy === 'upload' ? 'Reading your list…' : 'Upload your guest list'}
          </button>
          <button className="btn btn-quiet btn-lg" onClick={play} disabled={!!busy}>
            {busy === 'play' ? 'Starting…' : '▶ Play demo'}
          </button>
          <input ref={file} type="file" accept=".csv,.xlsx" hidden
                 onChange={e => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = '' }} />
        </div>
        <p className="faint small">
          CSV or Excel. Columns we read: name, family, side, age, relation, needs, diet, language, RSVP, party size.
        </p>
        {error && <p className="notice notice-error" role="alert">{error}</p>}
        {result && <ImportReport r={result} onContinue={() => result.event && onOpen(result.event.id)} />}
      </section>
    </main>
  )
}

function ImportReport({ r, onContinue }: { r: ImportResult; onContinue: () => void }) {
  const issues = [...r.errors.map(e => ({ ...e, kind: 'Skipped' })), ...r.warnings.map(w => ({ ...w, kind: 'Note' }))]
    .sort((a, b) => a.row - b.row)
  return (
    <div className="import-report" role="status">
      <h2>
        {r.guests.length ? `${r.guests.length} guests read.` : 'No guests could be read.'}
        {r.errors.length > 0 && ` ${r.errors.length} row${r.errors.length > 1 ? 's' : ''} skipped.`}
      </h2>
      <ul>
        {issues.slice(0, 8).map((x, i) => (
          <li key={i}><span className={x.kind === 'Skipped' ? 'tag-bad' : 'tag-note'}>{x.kind}</span>
            {x.row > 0 && <>Row {x.row}{x.name ? ` (${x.name})` : ''}: </>}{x.message}</li>
        ))}
        {issues.length > 8 && <li className="faint">and {issues.length - 8} more</li>}
      </ul>
      {r.event
        ? <button className="btn btn-primary" onClick={onContinue}>Continue with {r.guests.length} guests</button>
        : <p className="faint small">Fix the file and upload it again.</p>}
    </div>
  )
}
