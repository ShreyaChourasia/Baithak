import { useEffect, useState, type FormEvent } from 'react'
import { api, type FindResult } from './api'
import Toran from './components/Toran'
import './finder.css'

type Lang = 'en' | 'hi'
type Match = FindResult['matches'][number]

const T = {
  en: {
    title: 'Find your table', name: 'Your name', find: 'Find', looking: 'Looking…', table: 'Table', family: 'family',
    walk: 'Walk in from the main entrance and follow the dotted line.', yours: 'Your table', entrance: 'Main entrance',
    stage: 'Stage', which: 'Which one is you?', again: 'Search another name',
    notReady: "Seating isn't ready yet. Please check again a little later.",
    none: 'No guest found with that name. Try your full name, or ask the family at the entrance.',
    bad: "This link isn't working. Please scan the QR code at the entrance again.",
    offline: "Couldn't connect. Check your internet and try again.", hint: 'Hindi or English spelling both work.',
  },
  hi: {
    title: 'अपनी मेज़ खोजें', name: 'आपका नाम', find: 'खोजें', looking: 'खोज रहे हैं…', table: 'मेज़', family: 'परिवार',
    walk: 'मुख्य द्वार से अंदर आएँ और बिंदुओं वाली रेखा पर चलें।', yours: 'आपकी मेज़', entrance: 'मुख्य द्वार',
    stage: 'मंच', which: 'इनमें से आप कौन हैं?', again: 'दूसरा नाम खोजें',
    notReady: 'बैठने की व्यवस्था अभी तैयार नहीं है। थोड़ी देर बाद फिर देखें।',
    none: 'इस नाम से कोई मेहमान नहीं मिला। पूरा नाम लिखकर देखें, या द्वार पर परिवार से पूछें।',
    bad: 'यह लिंक काम नहीं कर रहा। द्वार पर लगा QR कोड फिर से स्कैन करें।',
    offline: 'कनेक्ट नहीं हो पाया। इंटरनेट देखें और फिर कोशिश करें।', hint: 'हिंदी या अंग्रेज़ी, किसी में भी लिखें।',
  },
}

/** Public phone page from the entrance QR. Shows only the searching guest's own table. */
export default function Finder({ token }: { token: string }) {
  const [lang, setLang] = useState<Lang>(() => (navigator.language.startsWith('hi') ? 'hi' : 'en'))
  const [info, setInfo] = useState<FindResult | null>(null)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'bad' | 'offline' | null>(null)
  const [matches, setMatches] = useState<Match[] | null>(null)
  const [picked, setPicked] = useState<Match | null>(null)
  const t = T[lang]

  useEffect(() => {
    api.find(token, '').then(setInfo).catch((e: Error) => setError(/reach/.test(e.message) ? 'offline' : 'bad'))
  }, [token])
  useEffect(() => { document.documentElement.lang = lang }, [lang])

  const search = async (e: FormEvent) => {
    e.preventDefault()
    if (!q.trim()) return
    setBusy(true); setError(null); setPicked(null)
    try {
      const r = await api.find(token, q)
      setInfo(r)
      setMatches(r.matches)
      if (r.matches.length === 1) setPicked(r.matches[0])
    } catch (err) {
      setError(/reach/.test((err as Error).message) ? 'offline' : 'bad')
    } finally {
      setBusy(false)
    }
  }
  const reset = () => { setMatches(null); setPicked(null); setQ('') }

  return (
    <div className="finder" lang={lang}>
      <Toran />
      <header className="fd-head">
        <p className="fd-wedding">{info?.wedding ?? ' '}</p>
        <div className="fd-lang" role="group" aria-label="Language">
          <button aria-pressed={lang === 'hi'} onClick={() => setLang('hi')} lang="hi">हिंदी</button>
          <button aria-pressed={lang === 'en'} onClick={() => setLang('en')} lang="en">English</button>
        </div>
      </header>

      <main className="fd-main">
        {error === 'bad' ? <p className="fd-msg" role="alert">{t.bad}</p>
          : picked && info ? (
            <section className="fd-answer" aria-live="polite">
              <p className="fd-who">{picked.name} · {picked.family} {t.family}</p>
              <p className="fd-table"><span>{t.table}</span> {picked.table}</p>
              <MiniMap info={info} tableId={picked.table_id} t={t} />
              <p className="fd-walk">{t.walk}</p>
              <button className="fd-btn fd-quiet" onClick={reset}>{t.again}</button>
            </section>
          ) : (
            <>
              <h1 className="fd-title">{t.title}</h1>
              {info && !info.ready ? <p className="fd-msg">{t.notReady}</p> : (
                <form onSubmit={search} className="fd-form">
                  <label htmlFor="fd-name">{t.name}</label>
                  <input id="fd-name" value={q} onChange={e => setQ(e.target.value)} autoComplete="name"
                         autoFocus enterKeyHint="search" placeholder={lang === 'hi' ? 'जैसे: राकेश शर्मा' : 'e.g. Rakesh Sharma'} />
                  <p className="fd-hint">{t.hint}</p>
                  <button className="fd-btn" disabled={busy || !q.trim()}>{busy ? t.looking : t.find}</button>
                </form>
              )}
              {error === 'offline' && <p className="fd-msg" role="alert">{t.offline}</p>}
              {matches && !busy && (matches.length === 0
                ? <p className="fd-msg" role="status">{t.none}</p>
                : (
                  <div className="fd-pick">
                    <p>{t.which}</p>
                    <ul>
                      {matches.map(m => (
                        <li key={m.name + m.table}>
                          <button onClick={() => setPicked(m)}>
                            <strong>{m.name}</strong><span>{m.family} {t.family}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
            </>
          )}
      </main>
    </div>
  )
}

/** The tent with only the entrance, the stage and the guest's table, plus a dotted path along the aisle. */
function MiniMap({ info, tableId, t }: { info: FindResult; tableId: string; t: typeof T.en }) {
  const { width: W, height: H, tables, features } = info.venue
  const door = features.find(f => f.kind === 'entrance' && /main/i.test(f.label ?? '')) ?? features.find(f => f.kind === 'entrance')
  const stage = features.find(f => f.kind === 'stage')
  const me = tables.find(x => x.id === tableId)!
  const dx = door ? door.x + (door.w ?? 0) / 2 : W / 2
  const dy = door ? door.y + (door.h ?? 0) / 2 : H
  const aisle = me.y + 3                       // walk in the gap below the table's row, not through tables
  const path = `M${dx} ${dy} L${dx} ${aisle} L${me.x} ${aisle} L${me.x} ${me.y + 1.6}`
  return (
    <svg className="fd-map" viewBox={`-2 -2 ${W + 4} ${H + 7}`} role="img" aria-label={`${t.yours}: ${t.table} ${me.label}`}>
      <rect x="0" y="0" width={W} height={H} rx="1.5" className="fd-tent" />
      {stage && <rect x={stage.x} y={stage.y} width={stage.w ?? 8} height={stage.h ?? 3} rx="0.6" className="fd-stage" />}
      {stage && <text x={stage.x + (stage.w ?? 8) / 2} y={stage.y + (stage.h ?? 3) / 2 + 0.7} className="fd-label">{t.stage}</text>}
      {tables.map(x => x.id !== tableId && <circle key={x.id} cx={x.x} cy={x.y} r="1.5" className="fd-other" />)}
      <path d={path} className="fd-path" />
      <circle cx={me.x} cy={me.y} r="2.6" className="fd-me" />
      <text x={me.x} y={me.y + 0.8} className="fd-me-num">{me.label}</text>
      <circle cx={dx} cy={dy} r="1.4" className="fd-door" />
      <text x={dx} y={Math.min(dy + 3.6, H + 4.5)} className="fd-label">{t.entrance}</text>
    </svg>
  )
}
