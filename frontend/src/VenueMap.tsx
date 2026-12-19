import { gsap } from 'gsap'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Derived, Feature, Guest, Plan, Table, Venue } from './api'
import { BrideGroom } from './components/BrideGroom'

const SEAT_R = 1.55   // metres from table centre to seat
const TABLE_R = 1.0
const DOT_R = 0.38

type Props = {
  venue: Venue
  derived: Derived
  plan?: Plan | null
  prevPlan?: Plan | null           // the plan before a re-plan: where moved guests glide from
  highlight?: Set<string>
  selectedGuest?: string | null
  onSelectGuest?: (id: string, anchor: DOMRect) => void
  guests?: Record<string, Guest>
  editing?: boolean
  dim?: boolean
  selectedTable?: string | null
  onSelectTable?: (id: string | null) => void
  onVenueChange?: (v: Venue) => void
}

type Drag = { kind: 'table' | 'feature' | 'ramp'; i: number; p?: number; ox: number; oy: number }
type Sel = { kind: 'table' | 'feature'; i: number } | null

function seatXY(t: Table, idx: number, capacity = t.capacity) {
  const a = -Math.PI / 2 + (idx * 2 * Math.PI) / capacity
  return [t.x + SEAT_R * Math.cos(a), t.y + SEAT_R * Math.sin(a)]
}

/** Warm glow and frosted cold zones, drawn from the same 1 m warmth grid the solver scores tables with. */
function heatImages(heat: Derived['heat']) {
  const PX = 12  // canvas pixels per metre
  const clamp = (n: number) => Math.max(0, Math.min(1, n))
  const layer = (alpha: (v: number) => number, rgb: [number, number, number]) => {
    const small = document.createElement('canvas')
    small.width = heat.cols
    small.height = heat.rows
    const sctx = small.getContext('2d')!
    const img = sctx.createImageData(heat.cols, heat.rows)
    heat.values.forEach((v, i) => img.data.set([...rgb, Math.round(255 * alpha(v))], i * 4))
    sctx.putImageData(img, 0, 0)
    const big = document.createElement('canvas')
    big.width = heat.cols * PX
    big.height = heat.rows * PX
    const ctx = big.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.filter = `blur(${PX}px)`  // where unsupported, smooth upscaling alone still reads as a glow
    ctx.drawImage(small, 0, 0, big.width, big.height)
    ctx.filter = 'none'
    return { big, ctx }
  }
  const warm = layer(v => 0.62 * Math.pow(clamp((v - 4.2) / 5.8), 1.1), [244, 170, 70])
  const cold = layer(v => clamp((2.9 - v) / 1.6), [255, 255, 255])
  // A faint cool tint plus a hatch, only where it is cold, fading with how cold it is
  cold.ctx.globalCompositeOperation = 'source-in'
  cold.ctx.fillStyle = 'rgba(79, 115, 145, 0.2)'
  cold.ctx.fillRect(0, 0, cold.big.width, cold.big.height)
  cold.ctx.globalCompositeOperation = 'source-atop'
  cold.ctx.strokeStyle = 'rgba(79, 115, 145, 0.75)'
  cold.ctx.lineWidth = 1.5
  cold.ctx.beginPath()
  for (let k = -cold.big.height; k < cold.big.width; k += 8) {
    cold.ctx.moveTo(k, cold.big.height)
    cold.ctx.lineTo(k + cold.big.height, 0)
  }
  cold.ctx.stroke()
  return { warm: warm.big.toDataURL(), cold: cold.big.toDataURL() }
}

export default function VenueMap({ venue, derived, plan, prevPlan, highlight, selectedGuest, onSelectGuest, guests, editing, dim, selectedTable, onSelectTable, onVenueChange }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const dotLayer = useRef<SVGGElement>(null)
  const trailLayer = useRef<SVGGElement>(null)
  const shown = useRef(plan?.version)
  const [draft, setDraft] = useState<Venue | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [sel, setSel] = useState<Sel>(null)
  const v = draft ?? venue
  const heat = useMemo(() => heatImages(derived.heat), [derived.heat])
  const W = v.width, H = v.height

  const toSvg = (e: React.PointerEvent) => {
    const pt = svg.current!.createSVGPoint()
    pt.x = e.clientX
    pt.y = e.clientY
    const p = pt.matrixTransform(svg.current!.getScreenCTM()!.inverse())
    return [p.x, p.y]
  }
  const snap = (n: number, max: number) => Math.max(0, Math.min(max, Math.round(n * 2) / 2))

  const startDrag = (e: React.PointerEvent, d: Omit<Drag, 'ox' | 'oy'>, at: [number, number]) => {
    if (!editing) return
    e.stopPropagation()
    ;(e.target as Element).setPointerCapture(e.pointerId)
    const [x, y] = toSvg(e)
    setDraft(structuredClone(venue))
    setDrag({ ...d, ox: x - at[0], oy: y - at[1] })
    if (d.kind !== 'ramp') setSel({ kind: d.kind, i: d.i })
  }
  const move = (e: React.PointerEvent) => {
    if (!drag || !draft) return
    const [px, py] = toSvg(e)
    const x = snap(px - drag.ox, W), y = snap(py - drag.oy, H)
    const next = structuredClone(draft)
    if (drag.kind === 'table') Object.assign(next.tables[drag.i], { x, y })
    else if (drag.kind === 'feature') Object.assign(next.features[drag.i], { x, y })
    else next.features[drag.i].points![drag.p!] = [x, y]
    setDraft(next)
  }
  const end = () => {
    if (drag && draft) onVenueChange?.(draft)
    setDrag(null)
    setDraft(null)
  }

  const add = (kind: string) => {
    const next = structuredClone(venue)
    const cx = Math.round(W / 2), cy = Math.round(H / 2)
    if (kind === 'table') {
      const n = Math.max(0, ...next.tables.map(t => parseInt(t.label) || 0)) + 1
      next.tables.push({ id: `T${n}`, label: String(n), x: cx, y: cy, capacity: 10 })
      setSel({ kind: 'table', i: next.tables.length - 1 })
    } else {
      const labels: Record<string, string> = { heater: 'Heater', entrance: 'Entrance', speaker: 'Speaker' }
      next.features.push({ kind, x: cx, y: cy, label: labels[kind] })
      setSel({ kind: 'feature', i: next.features.length - 1 })
    }
    onVenueChange?.(next)
  }
  const remove = () => {
    if (!sel) return
    const next = structuredClone(venue)
    if (sel.kind === 'table') next.tables.splice(sel.i, 1)
    else next.features.splice(sel.i, 1)
    setSel(null)
    onVenueChange?.(next)
  }

  // Warmth spreads out from each heater when the map first appears
  const reveal = useRef<SVGMaskElement>(null)
  useLayoutEffect(() => {
    if (!reveal.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // radius, not scale: GSAP can't measure elements inside a <mask>; four circles, so this is cheap
    const tw = gsap.from(reveal.current.querySelectorAll('circle'), { attr: { r: 1 }, duration: 1.8, ease: 'power2.out', stagger: 0.15 })
    return () => { tw.progress(1).kill() }
  }, [])
  const heaters = v.features.filter(f => f.kind === 'heater')

  const tablesById = useMemo(() => Object.fromEntries(v.tables.map(t => [t.id, t])), [v.tables])
  const showDots = plan?.status === 'ok' && guests && !editing
  const span = (g: Guest) => g.party_size + (g.tags.includes('wheelchair') ? 1 : 0)
  const dots: { key: string; x: number; y: number; g: Guest; ghost: boolean; tid: string }[] = []
  const taken = new Set<string>()
  if (showDots) {
    for (const [gid, [tid, idx]] of Object.entries(plan!.seats)) {
      const t = tablesById[tid], g = guests![gid]
      if (!t || !g) continue
      for (let k = 0; k < span(g); k++) {   // a wheelchair or a "+1" fills the next seat too
        const [x, y] = seatXY(t, idx + k)
        dots.push({ key: k ? `${gid}+${k}` : gid, x, y, g, ghost: k > 0, tid })
        taken.add(`${tid}:${idx + k}`)
      }
    }
  }

  const family = selectedGuest && guests?.[selectedGuest]?.household
  const focused = (d: { g: Guest; tid: string }) =>
    highlight?.size ? highlight.has(d.g.id)
      : family ? d.g.household === family
      : selectedTable ? d.tid === selectedTable : true
  const focusTables = !!selectedTable && !editing

  // The 6 PM moment: after a re-plan, only moved guests glide (lead), then newcomers appear (support).
  // Everyone else stays perfectly still. Reduced motion: instant swap, the highlight ring does the telling.
  useLayoutEffect(() => {
    if (!plan || plan.version === shown.current) return
    shown.current = plan.version
    if (!dotLayer.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (plan.kind !== 'replan' || !plan.diff || !prevPlan) {
      // A fresh plan: seats fill in as a wave rolling back from the stage
      const els = [...dotLayer.current.querySelectorAll<SVGCircleElement>('circle[data-key]')]
      els.sort((a, b) => +a.getAttribute('cy')! - +b.getAttribute('cy')! || +a.getAttribute('cx')! - +b.getAttribute('cx')!)
      const wave = gsap.from(els, { attr: { r: 0 }, duration: 0.5, ease: 'back.out(2)', stagger: { amount: 1.1 } })
      return () => { wave.progress(1).kill() }
    }
    const moved = new Set(plan.diff.moved.map(m => m[0]))
    const added = new Set(plan.diff.added)
    const tl = gsap.timeline()
    let mi = 0, ai = 0
    const lead = (i: number) => 0.18 * Math.log1p(i * 1.6)   // shrinking gaps: a wave, not a metronome
    dotLayer.current.querySelectorAll<SVGCircleElement>('circle[data-key]').forEach(el => {
      const [gid, k] = el.dataset.key!.split('+')
      const old = prevPlan.seats[gid]
      if (moved.has(gid) && old && tablesById[old[0]]) {
        const [x0, y0] = seatXY(tablesById[old[0]], old[1] + (+k || 0))
        const x1 = +el.getAttribute('cx')!, y1 = +el.getAttribute('cy')!
        const bend = 0.22 * Math.hypot(x1 - x0, y1 - y0)
        const len = Math.hypot(x1 - x0, y1 - y0) || 1
        const cx = (x0 + x1) / 2 - ((y1 - y0) / len) * bend, cy = (y0 + y1) / 2 + ((x1 - x0) / len) * bend
        const at = (t: number) => [(1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1, (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y1]
        el.setAttribute('cx', String(x0)); el.setAttribute('cy', String(y0))
        const delay = lead(mi++)
        if (!k && trailLayer.current) {
          const trail = document.createElementNS('http://www.w3.org/2000/svg', 'path')
          trail.setAttribute('d', `M${x0} ${y0} Q${cx} ${cy} ${x1} ${y1}`)
          trail.setAttribute('class', 'trail')
          trailLayer.current.appendChild(trail)
          const L = trail.getTotalLength()
          tl.fromTo(trail, { strokeDasharray: L, strokeDashoffset: L, opacity: 0.9 },
            { strokeDashoffset: 0, duration: 0.85, ease: 'power3.inOut' }, delay)
            .to(trail, { opacity: 0, duration: 0.6, ease: 'power1.out', onComplete: () => trail.remove() }, delay + 0.85)
        }
        const o = { t: 0 }
        tl.to(o, { t: 1, duration: 0.85, ease: 'power3.inOut', onUpdate: () => {
          const [x, y] = at(o.t); el.setAttribute('cx', String(x)); el.setAttribute('cy', String(y))
        } }, delay)
      } else if (added.has(gid)) {
        tl.from(el, { attr: { r: 0 }, duration: 0.45, ease: 'back.out(2.2)' }, 0.75 + lead(ai++) * 0.5)
      }
    })
    return () => { tl.progress(1).kill() }   // interrupted (new plan, unmount): jump to the end state
  }, [plan, prevPlan, tablesById])

  return (
    <div ref={wrap} className={`map${editing ? ' map-editing' : ''}${dim ? ' map-dim' : ''}`}>
      <Snow />
      {editing && (
        <div className="map-tools" role="toolbar" aria-label="Venue editor">
          <button className="btn" onClick={() => add('table')}>Add table</button>
          <button className="btn" onClick={() => add('heater')}>Add heater</button>
          <button className="btn" onClick={() => add('entrance')}>Add entrance</button>
          <button className="btn" onClick={() => add('speaker')}>Add speaker</button>
          <button className="btn" onClick={remove} disabled={!sel}>Remove selected</button>
          <span className="faint small">Drag anything to move it. Warmth updates when you let go.</span>
        </div>
      )}
      <svg ref={svg} viewBox={`-3 -3 ${W + 6} ${H + 6}`} preserveAspectRatio="xMidYMid meet"
           onPointerMove={move} onPointerUp={end} onPointerCancel={end}
           onClick={() => { onSelectTable?.(null); setSel(null) }}
           role="img" aria-label={`${v.name || 'Venue'} map with ${v.tables.length} tables`}>
        <defs>
          <radialGradient id="bk-glow">
            <stop offset="0" stopColor="#ffb648" stopOpacity="0.95" />
            <stop offset="0.45" stopColor="#f7a43a" stopOpacity="0.45" />
            <stop offset="1" stopColor="#f2a33a" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="bk-reveal">
            <stop offset="0.7" stopColor="#fff" />
            <stop offset="1" stopColor="#000" />
          </radialGradient>
          {heaters.length > 0 && (
            <mask id="bk-heat-reveal" ref={reveal} maskUnits="userSpaceOnUse" x={-3} y={-3} width={W + 6} height={H + 6}>
              {heaters.map((f, i) => <circle key={i} cx={f.x} cy={f.y} r={Math.max(W, H)} fill="url(#bk-reveal)" />)}
            </mask>
          )}
        </defs>
        <rect x="0" y="0" width={W} height={H} rx="0.6" className="tent" />
        <rect x="0.45" y="0.45" width={W - 0.9} height={H - 0.9} rx="0.4" className="tent-seam" />
        <image href={heat.warm} x="0" y="0" width={W} height={H} preserveAspectRatio="none" className="heat"
               mask={heaters.length ? 'url(#bk-heat-reveal)' : undefined} />
        <image href={heat.cold} x="0" y="0" width={W} height={H} preserveAspectRatio="none" />

        <TentDressing W={W} H={H} entrances={v.features.filter(f => f.kind === 'entrance')} />
        {v.features.map((f, i) => (
          <FeatureMark key={i} f={f} selected={sel?.kind === 'feature' && sel.i === i}
                       onDown={(e, p) => f.kind === 'ramp' && p !== undefined
                         ? startDrag(e, { kind: 'ramp', i, p }, f.points![p] as [number, number])
                         : startDrag(e, { kind: 'feature', i }, [f.x, f.y])}
                       editing={!!editing} />
        ))}

        {v.tables.map((t, i) => {
          const s = derived.tables[t.id]
          const n = plan?.tables[t.id]?.length ?? 0
          const selected = selectedTable === t.id || (sel?.kind === 'table' && sel.i === i)
          const label = `Table ${t.label}. ${s ? `Warmth ${Math.round(s.warmth)} of 10.` : ''}${s?.accessible ? ' On the ramp path.' : ''}${plan ? ` ${n} guests.` : ''}`
          return (
            <g key={t.id} style={{ '--i': i } as React.CSSProperties} className={`table${selected ? ' is-selected' : ''}${focusTables && !selected ? ' table-dim' : ''}`}
               tabIndex={editing ? -1 : 0} role="button" aria-label={label} aria-pressed={selected}
               onPointerDown={e => startDrag(e, { kind: 'table', i }, [t.x, t.y])}
               onClick={e => { e.stopPropagation(); if (!editing) onSelectTable?.(selectedTable === t.id ? null : t.id) }}
               onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectTable?.(t.id) } }}>
              <circle cx={t.x} cy={t.y} r={SEAT_R + 0.75} className="table-hit" />
              <circle cx={t.x} cy={t.y} r={SEAT_R + 0.55} className="table-ring" />
              <circle cx={t.x} cy={t.y} r={TABLE_R} className="table-top" />
              {Array.from({ length: t.capacity }, (_, k) => {
                const [x, y] = seatXY(t, k)
                return taken.has(`${t.id}:${k}`) ? null
                  : <circle key={k} cx={x} cy={y} r={DOT_R * 0.8} className="seat-empty" />
              })}
              <text x={t.x} y={t.y} className="table-num">{t.label}</text>
            </g>
          )
        })}

        <g ref={trailLayer} className="trails" />
        <g ref={dotLayer} className="dots">
          {dots.map(d => (
            <circle key={d.key} data-key={d.key} cx={d.x} cy={d.y} r={DOT_R}
                    className={`dot side-${d.g.side || 'none'}${d.ghost ? ' dot-ghost' : ''}${highlight?.has(d.g.id) ? ' dot-hl' : ''}${selectedGuest === d.g.id ? ' dot-sel' : ''}${focused(d) ? '' : ' dot-dim'}`}
                    onClick={e => { e.stopPropagation(); onSelectGuest?.(d.g.id, (e.target as Element).getBoundingClientRect()) }}>
              {!d.ghost && <title>{d.g.name}{d.g.relation ? `, ${d.g.relation}` : ''}</title>}
            </circle>
          ))}
        </g>
      </svg>
      {!editing && <Couple venue={v} box={box} celebrate={plan?.status === 'ok' ? plan.version : undefined} />}
    </div>
  )
}

/** Light snow outside the tent: it falls behind the SVG, so the tent floor hides it inside. */
function Snow() {
  const flakes = useMemo(() => Array.from({ length: 56 }, (_, i) => ({
    left: `${(i * 37) % 100}%`, size: 3 + (i % 3), d: 9 + (i * 7) % 8, delay: -((i * 13) % 17), dx: ((i % 5) - 2) * 14,
  })), [])
  return (
    <div className="snow" aria-hidden="true">
      {flakes.map((f, i) => (
        <span key={i} style={{ left: f.left, width: f.size, height: f.size, animationDuration: `${f.d}s`, animationDelay: `${f.delay}s`, '--dx': `${f.dx}px` } as React.CSSProperties} />
      ))}
    </div>
  )
}

/** The couple stands on the mandap. Drawn as HTML over the map (Chrome misplaces animated HTML inside SVG
 *  foreignObject), positioned with the same maths as the SVG viewBox (xMidYMid meet, 3 m margin). */
function Couple({ venue, box, celebrate }: { venue: Venue; box: { w: number; h: number }; celebrate?: number }) {
  const f = venue.features.find(x => x.kind === 'stage' && x.w && x.h)
  if (!f || !box.w) return null
  const vw = venue.width + 6, vh = venue.height + 6
  const k = Math.min(box.w / vw, box.h / vh)
  const ox = (box.w - vw * k) / 2, oy = (box.h - vh * k) / 2
  const w = Math.min(9, f.w! * 0.55) * k, h = w * 182 / 240
  const left = ox + (f.x + f.w! / 2 + 3) * k - w / 2, top = oy + (f.y + f.h! + 3) * k - h + 0.15 * k
  return (
    <div className="couple" style={{ left, top, width: w }}>
      <BrideGroom size={w} celebrate={celebrate} />
    </div>
  )
}

function FeatureMark({ f, selected, editing, onDown }: {
  f: Feature; selected: boolean; editing: boolean; onDown: (e: React.PointerEvent, p?: number) => void
}) {
  const cls = `feature f-${f.kind}${selected ? ' is-selected' : ''}`
  if (f.kind === 'ramp' && f.points) {
    const pts = f.points.map(p => p.join(',')).join(' ')
    const [a, b] = [f.points[0], f.points[f.points.length - 1]]
    const vertical = Math.abs(a[0] - b[0]) < Math.abs(a[1] - b[1])
    const mid = [a[0] + (b[0] - a[0]) * 0.22, a[1] + (b[1] - a[1]) * 0.22]   // near the entrance end, clear of heaters
    return (
      <g className={cls}>
        <polyline points={pts} className="ramp" />
        <text x={mid[0] + (vertical ? 0.6 : 0)} y={mid[1] + (vertical ? 0 : -0.6)} className="f-label ramp-label"
              transform={vertical ? `rotate(-90 ${mid[0] + 0.6} ${mid[1]})` : undefined}>Ramp path</text>
        {editing && f.points.map((p, k) => (
          <circle key={k} cx={p[0]} cy={p[1]} r="0.7" className="handle" onPointerDown={e => onDown(e, k)} />
        ))}
      </g>
    )
  }
  if (f.kind === 'stage' && f.w && f.h) return <Mandap f={f} cls={cls} onDown={onDown} />
  if (f.w && f.h) {
    return (
      <g className={cls} onPointerDown={e => onDown(e)}>
        <rect x={f.x} y={f.y} width={f.w} height={f.h} rx="0.4" className="f-area" />
        <text x={f.x + f.w / 2} y={f.y + f.h / 2} className="f-label"
              transform={f.h > f.w * 2 ? `rotate(-90 ${f.x + f.w / 2} ${f.y + f.h / 2})` : undefined}>{f.label}</text>
      </g>
    )
  }
  if (f.kind === 'heater') {
    return (
      <g className={cls} onPointerDown={e => onDown(e)}>
        <circle cx={f.x} cy={f.y} r="2.6" fill="url(#bk-glow)" className="heater-glow" />
        {/* a patio heater seen from the front: reflector hood, glowing column, pole, base */}
        <g className="heater-icon" transform={`translate(${f.x} ${f.y})`}>
          <path d="M-0.75 -0.95 L0.75 -0.95 L0.42 -0.7 L-0.42 -0.7 Z" className="heater-hood" />
          <rect x="-0.2" y="-0.7" width="0.4" height="0.75" rx="0.12" className="heater-flame" />
          <rect x="-0.06" y="0.05" width="0.12" height="0.6" className="heater-pole" />
          <ellipse cx="0" cy="0.72" rx="0.42" ry="0.14" className="heater-pole" />
        </g>
        {editing && <circle cx={f.x} cy={f.y} r="1.1" className="hit" />}
      </g>
    )
  }
  if (f.kind === 'entrance') {
    return (
      <g className={cls} onPointerDown={e => onDown(e)}>
        <circle cx={f.x} cy={f.y} r="0.9" className="entrance" />
        <text x={f.x} y={f.y} className="f-label entrance-label"
              {...entranceLabel(f)}>{f.label}</text>
        {editing && <circle cx={f.x} cy={f.y} r="1.2" className="hit" />}
      </g>
    )
  }
  if (f.kind === 'speaker') {
    return (
      <g className={cls} onPointerDown={e => onDown(e)}>
        <rect x={f.x - 0.5} y={f.y - 0.4} width="1" height="0.8" rx="0.15" className="speaker" />
        {editing && <circle cx={f.x} cy={f.y} r="1.1" className="hit" />}
      </g>
    )
  }
  return (
    <g className={cls} onPointerDown={e => onDown(e)}>
      <circle cx={f.x} cy={f.y} r="0.5" className="f-area" />
      <text x={f.x} y={f.y + 1.3} className="f-label">{f.label}</text>
    </g>
  )
}

/** Fabric valance and fairy lights along the top, wind drifting in at each entrance. */
function TentDressing({ W, H, entrances }: { W: number; H: number; entrances: Feature[] }) {
  const sc = 1.2
  const valance = `M0 0 ` + Array.from({ length: Math.round(W / sc) }, () => `a${sc / 2} ${sc / 2.2} 0 0 0 ${sc} 0`).join(' ') + ' Z'
  const sags = 8, sw = W / sags
  const string = `M0.4 0.9 ` + Array.from({ length: sags }, (_, i) => `Q${sw * i + sw / 2} 2.1 ${sw * (i + 1)} 0.9`).join(' ')
  const bulbs = Array.from({ length: sags * 5 }, (_, k) => {
    const i = Math.floor(k / 5), t = (k % 5 + 0.5) / 5
    return [sw * i + sw * t, 0.9 + 1.2 * 2 * t * (1 - t) * 2 * 0.5]
  })
  return (
    <g className="tent-dressing" aria-hidden="true">
      <path d={valance} className="valance" />
      <path d={string} className="lights-string" />
      {bulbs.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="0.2" className="bulb" style={{ '--i': (i * 7) % 11 } as React.CSSProperties} />)}
      {entrances.map((f, i) => {
        const a = f.y >= H - 1 ? -90 : f.x >= W - 1 ? 180 : f.x <= 1 ? 0 : 90   // which way is "into the tent"
        return (
          <g key={i} transform={`translate(${f.x} ${f.y}) rotate(${a})`} className="wind">
            {[-1.3, 0, 1.3].map((o, k) => (
              <path key={k} d={`M0.6 ${o} q0.8 -0.35 1.6 0 t1.6 0`} style={{ '--k': k } as React.CSSProperties} />
            ))}
          </g>
        )
      })}
    </g>
  )
}

/** The stage as a small mandap: platform, four pillars, a draped canopy with marigold strings. */
function Mandap({ f, cls, onDown }: { f: Feature; cls: string; onDown: (e: React.PointerEvent) => void }) {
  const x = f.x, y = f.y, w = f.w!, h = f.h!
  const pillars = [x + 0.8, x + w * 0.27, x + w * 0.73, x + w - 0.8]
  const swags = 4, sw = w / swags
  const drape = `M${x} ${y + 0.3}` + Array.from({ length: swags }, (_, i) => ` Q${x + sw * i + sw / 2} ${y + 1.6} ${x + sw * (i + 1)} ${y + 0.3}`).join('') + ` L${x + w} ${y} L${x} ${y} Z`
  return (
    <g className={cls} onPointerDown={e => onDown(e)} aria-label={f.label}>
      <rect x={x} y={y} width={w} height={h} rx="0.4" className="f-area mandap-floor" />
      <rect x={x + 0.3} y={y + h - 0.7} width={w - 0.6} height="0.45" rx="0.2" className="mandap-step" />
      {pillars.map((px, i) => <rect key={i} x={px - 0.17} y={y + 0.5} width="0.34" height={h - 1} rx="0.15" className="mandap-pillar" />)}
      <path d={drape} className="mandap-drape" />
      {Array.from({ length: swags + 1 }, (_, i) => (
        <line key={i} x1={x + sw * i} y1={y + 0.3} x2={x + sw * i} y2={y + 1.9} className="mandap-string" />
      ))}
    </g>
  )
}

/** Put an entrance label inside the tent, beside the door, so it never sits on the ramp or a wall. */
function entranceLabel(f: Feature) {
  const at = (dx: number, dy: number, textAnchor: 'start' | 'middle' | 'end') => ({ dx, dy, style: { textAnchor } })
  if (f.x > 50) return { x: f.x + 1.6, dy: 0, transform: `rotate(90 ${f.x + 1.6} ${f.y})`, style: { textAnchor: 'middle' as const } }  // along the outside of the wall
  if (f.y > 30) return at(1.2, -1.5, 'start')
  if (f.x < 10) return at(1.4, -1.4, 'start')
  return at(0, 1.6, 'middle')
}
