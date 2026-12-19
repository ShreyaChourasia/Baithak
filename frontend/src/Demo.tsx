import { useEffect, useRef, useState } from 'react'
import { api, type Draft, type Plan, type Run, type SavedRule, type WeddingEvent } from './api'

/** The demo story, run against the real API: real parser, real solver, real re-plan.
 *  The event was created with a fixed solver work limit, so every run gives the same plan. */
const RULES = ['Sharma chacha aur Verma mama ko alag rakhna', 'Dadi heater ke paas', 'keep all the college friends together']
const DADI = /kamla/i               // the story's Dadi is the bride's grandmother
const STEPS = 5

type Controls = {
  ev: WeddingEvent
  startPlan: (stable?: boolean) => Promise<Run | null>
  onRules: (rules: SavedRule[]) => void
  onGuests: (guests: WeddingEvent['guests'], label: string) => void
  showWhy: (guestId: string) => void
  onDone: () => void
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const SOUND_KEY = 'baithak.demo-sound'

/** Read a caption aloud with the browser's own voice (Indian English if installed). Resolves when done,
 *  or after a word-count estimate if the browser never reports the end (some headless or voiceless setups). */
function speak(text: string): Promise<void> {
  const synth = window.speechSynthesis
  if (!synth) return Promise.resolve()
  synth.cancel()
  const u = new SpeechSynthesisUtterance(text.replace(/ · /g, ', ').replace(/[“”]/g, ''))
  const voices = synth.getVoices()
  u.voice = voices.find(v => v.lang === 'en-IN') ?? voices.find(v => v.lang.startsWith('en')) ?? null
  u.lang = u.voice?.lang ?? 'en-IN'
  u.rate = 0.98
  const words = text.split(/\s+/).length
  return new Promise(resolve => {
    const fallback = setTimeout(resolve, 1500 + words * 450)
    u.onend = u.onerror = () => { clearTimeout(fallback); resolve() }
    synth.speak(u)
  })
}

export default function DemoBar({ ev, startPlan, onRules, onGuests, showWhy, onDone }: Controls) {
  const [step, setStep] = useState(0)
  const [line, setLine] = useState('Starting the demo…')
  const [state, setState] = useState<'running' | 'done' | 'error'>('running')
  const stop = useRef(false)
  const started = useRef(false)
  const [sound, setSound] = useState(() => localStorage.getItem(SOUND_KEY) !== 'off')
  const soundRef = useRef(sound)
  const toggleSound = () => {
    const on = !sound
    setSound(on); soundRef.current = on
    localStorage.setItem(SOUND_KEY, on ? 'on' : 'off')
    if (!on) window.speechSynthesis?.cancel()
  }
  useEffect(() => () => window.speechSynthesis?.cancel(), [])   // leaving the planner stops the voice

  useEffect(() => {
    if (started.current) return       // StrictMode mounts twice in dev; run the story once
    started.current = true
    const say = async (n: number, text: string, ms: number) => {
      if (stop.current) throw new Error('stopped')
      setStep(n); setLine(text)
      await Promise.all([sleep(ms), soundRef.current ? speak(text) : null])   // the caption stays up until it's been read
      if (stop.current) throw new Error('stopped')
    }
    const plan = async (stable: boolean): Promise<Plan> => {
      let r = await startPlan(stable)
      if (!r || r.status === 'error') throw new Error(r?.error ?? 'Planning failed.')
      while (r.status === 'running') { await sleep(400); r = await api.run(r.id) }
      if (r.status === 'error' || !r.plan) throw new Error(r.error ?? 'Planning failed.')
      if (r.plan.status !== 'ok') throw new Error(r.plan.message || 'No plan found.')
      return r.plan
    }
    ;(async () => {
      try {
        const seated = ev.guests.filter(g => g.rsvp === 'yes').length
        await say(1, `${seated} guests and the winter tent are loaded. The hatched corners by the doors are cold and draughty.`, 3500)
        for (const text of RULES) {
          await say(2, `Typing a family rule: “${text}”`, 1800)
          const out = await api.parseRule(ev.id, text)
          if (out.error || !out.draft) throw new Error(out.error ?? `Couldn't read “${text}”.`)
          const draft: Draft = structuredClone(out.draft)
          for (const s of draft.slots) {
            if (s.selected.length) continue
            const pick = s.candidates.find(c => DADI.test(c.label)) ?? s.candidates[0]
            if (!pick) throw new Error(`No guest matches “${s.mention}”.`)
            s.selected = [pick.id]
          }
          const { summary, missing } = await api.previewRule(ev.id, draft)
          if (missing.length) throw new Error(missing.join(' '))
          await say(2, `Understood: ${summary} Confirming.`, 3200)
          onRules(await api.addRule(ev.id, draft))
        }
        await say(3, 'Planning the seats: the real solver, step by step.', 600)
        const first = await plan(false)
        const [kept, total] = first.rules_satisfied
        await say(3, `Plan ready: ${kept} of ${total} rules kept. ${first.story?.[0] ?? ''}`, 3500)
        const dadi = ev.guests.find(g => g.relation.toLowerCase().includes('dadi') && DADI.test(g.name))
          ?? ev.guests.find(g => DADI.test(g.name))
        if (dadi) {
          showWhy(dadi.id)
          await say(4, `Why here? ${dadi.name.split(' ')[0]} Dadi's reasons come straight from the solver.`, 5000)
        }
        const late = ev.guests.filter(g => g.rsvp === 'pending' && /kapoor/i.test(g.household))
        if (!late.length) throw new Error('The Kapoor family is missing from this guest list.')
        const label = `${late[0].household}: ${late.length} confirmed`
        showWhy('')                       // back to the whole tent, so every glide is in view
        await say(5, `6 PM: the ${late[0].household} (+${late.length}) just confirmed.`, 2500)
        const r = await api.rsvp(ev.id, late.map(g => g.id), 'yes')
        onGuests(r.guests, label)
        const re = await plan(true)
        const d = re.diff!
        await say(5, `${d.added.length} added · ${d.moved.length} moved · ${d.rules_broken} rules broken. Only those guests moved.`, 1000)
        setState('done')
      } catch (e) {
        if ((e as Error).message === 'stopped') return onDone()
        setState('error'); setLine((e as Error).message)
      }
    })()
  }, [ev, startPlan, onRules, onGuests, showWhy, onDone])

  return (
    <div className={`demo-bar demo-${state}`} role="status" aria-live="polite">
      <span className="demo-tag">{state === 'error' ? `Demo stopped at step ${step}` : state === 'done' ? 'Demo finished' : `Demo · step ${step} of ${STEPS}`}</span>
      <p>{line}</p>
      {state === 'running'
        ? <>
            <button className="btn btn-quiet" onClick={toggleSound} aria-pressed={sound}>{sound ? 'Sound on' : 'Sound off'}</button>
            <button className="btn btn-quiet" onClick={() => { stop.current = true; window.speechSynthesis?.cancel() }}>Stop demo</button>
          </>
        : <button className="btn" onClick={onDone}>Close</button>}
    </div>
  )
}
