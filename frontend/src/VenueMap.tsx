import { gsap } from 'gsap'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Derived, Feature, Guest, Plan, SavedRule, Table, Venue } from './api'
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
  rules?: SavedRule[]
}
type View = { x: number; y: number; w: number; h: number }

/** The symbol a guest's dot carries, most important first. */
function symbolOf(g: Guest): 'wheelchair' | 'hearing' | 'infant' | 'elder' | null {
  if (g.tags.includes('wheelchair')) return 'wheelchair'
  if (g.tags.includes('hearing_impaired')) return 'hearing'
  if (g.age !== null && g.age <= 1) return 'infant'
  if (g.age !== null && g.age >= 75) return 'elder'
  return null
}
const SIDE_FILL: Record<string, string> = { bride: '#d6336c', groom: '#12897b', none: '#7f6e60' }

/** White marks drawn in a 0..1 box, so they ride along with the dot wherever it is animated to. */
export function SymbolMark({ sym }: { sym: string }) {
  const st = { fill: 'none', stroke: '#fff', strokeWidth: 0.1, strokeLinecap: 'round' as const }
  if (sym === 'elder') return <circle cx=".5" cy=".5" r=".28" {...st} />
  if (sym === 'infant') return <circle cx=".5" cy=".5" r=".15" fill="#fff" />
  if (sym === 'wheelchair') return <><circle cx=".5" cy=".55" r=".22" {...st} strokeWidth={0.09} /><path d="M.5 .2 v.35 h.18" {...st} strokeWidth={0.09} /></>
  return <path d="M.4 .28 q.16 .22 0 .44 M.56 .2 q.26 .3 0 .6" {...st} strokeWidth={0.09} />
}
function DotPatterns() {
  return <>{Object.entries(SIDE_FILL).flatMap(([side, fill]) => ['elder', 'infant', 'wheelchair', 'hearing'].map(sym => (
    <pattern key={`${side}-${sym}`} id={`dp-${side}-${sym}`} patternContentUnits="objectBoundingBox" width="1" height="1">
      <circle cx=".5" cy=".5" r=".5" fill={fill} /><SymbolMark sym={sym} />
    </pattern>
  )))}</>
}

/** Table ring colour from warmth: cool slate when draughty, through sand, to amber by a heater. */
function warmColor(w: number) {
  const mix = (a: number[], b: number[], t: number) => a.map((x, i) => Math.round(x + (b[i] - x) * t))
  const cold = [79, 115, 145], mid = [214, 200, 178], warm = [242, 163, 58]
  const t = Math.max(0, Math.min(1, (w - 2) / 7))
  const c = t < 0.5 ? mix(cold, mid, t * 2) : mix(mid, warm, (t - 0.5) * 2)
  return `rgb(${c.join(' ')})`
}

/** Fewest table-to-table steps between two tables, using the solver's neighbour map. */
function hops(adj: Record<string, string[]>, a: string, b: string) {
  const seen = new Set([a]); let ring = [a]
  for (let d = 0; ring.length; d++) {
    if (ring.includes(b)) return d
    ring = ring.flatMap(t => adj[t] ?? []).filter(t => !seen.has(t) && seen.add(t))
  }
  return -1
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

export default function VenueMap({ venue, derived, plan, prevPlan, highlight, selectedGuest, onSelectGuest, guests, editing, dim, selectedTable, onSelectTable, onVenueChange, rules }: Props) {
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
  const fit: View = { x: -3, y: -3, w: W + 6, h: H + 6 }
  const [view, setView] = useState<View | null>(null)          // null = fit to screen
  const vb = view ?? fit
  const k = box.w ? Math.min(box.w / vb.w, box.h / vb.h) : 0
  const toPx = (x: number, y: number) => [(box.w - vb.w * k) / 2 + (x - vb.x) * k, (box.h - vb.h * k) / 2 + (y - vb.y) * k]
  const clientToSvg = (cx: number, cy: number) => {
    const pt = svg.current!.createSVGPoint(); pt.x = cx; pt.y = cy
    const p = pt.matrixTransform(svg.current!.getScreenCTM()!.inverse()); return [p.x, p.y]
  }
  const zoomAt = (factor: number, cx: number, cy: number) => setView(cur => {
    const c = cur ?? fit
    const w = Math.max(fit.w * 0.22, c.w * factor)
    if (w >= fit.w) return null
    const f = w / c.w
    return { x: cx - (cx - c.x) * f, y: cy - (cy - c.y) * f, w, h: c.h * f }
  })
  const pointers = useRef(new Map<number, [number, number]>())
  const pan = useRef<{ x: number; y: number; view: View; moved: boolean; pinch?: number } | null>(null)
  const suppressClick = useRef(false)
  useEffect(() => {   // wheel zoom needs a non-passive listener to stop the page scrolling
    const el = svg.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const [x, y] = clientToSvg(e.clientX, e.clientY)
      zoomAt(Math.exp(e.deltaY * 0.0015), x, y)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  })
  const panDown = (e: React.PointerEvent) => {
    if (editing) return
    pointers.current.set(e.pointerId, [e.clientX, e.clientY])
    pan.current = { x: e.clientX, y: e.clientY, view: vb, moved: false }
  }
  const panMove = (e: React.PointerEvent) => {
    if (!pan.current || !pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, [e.clientX, e.clientY])
    const pts = [...pointers.current.values()]
    if (pts.length === 2) {          // pinch: zoom around the midpoint of two fingers
      const d = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1])
      if (pan.current.pinch) {
        const [x, y] = clientToSvg((pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2)
        zoomAt(pan.current.pinch / d, x, y)
      }
      pan.current.pinch = d; pan.current.moved = true
      return
    }
    const dx = e.clientX - pan.current.x, dy = e.clientY - pan.current.y
    if (!pan.current.moved && Math.hypot(dx, dy) < 5) return
    if (!view) return                // nothing to pan when the whole tent fits
    if (!pan.current.moved) svg.current?.setPointerCapture(e.pointerId)
    pan.current.moved = true
    setView({ ...pan.current.view, x: pan.current.view.x - dx / k, y: pan.current.view.y - dy / k })
  }
  const panUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (pan.current?.moved) { suppressClick.current = true; setTimeout(() => { suppressClick.current = false }, 0) }
    if (!pointers.current.size) pan.current = null
  }

  // Hover: a table shows its card once the pointer settles; a guest lights up their family
  const [hoverT, setHoverT] = useState<string | null>(null)
  const [hoverG, setHoverG] = useState<string | null>(null)
  const hoverTimer = useRef(0)
  const enterTable = (e: React.PointerEvent, id: string) => {
    if (editing || e.pointerType !== 'mouse') return
    clearTimeout(hoverTimer.current)
    hoverTimer.current = window.setTimeout(() => setHoverT(id), 160)
  }
  const leaveTable = () => { clearTimeout(hoverTimer.current); setHoverT(null) }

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

  const focusG = hoverG ?? selectedGuest ?? null
  const family = focusG && guests?.[focusG]?.household
  const focused = (d: { g: Guest; tid: string }) =>
    family ? d.g.household === family
      : highlight?.size ? highlight.has(d.g.id)
      : selectedTable ? d.tid === selectedTable : true
  const focusTables = !!selectedTable && !editing

  // Where guests walk in from: the main entrance
  const door = (() => {
    const e = v.features.find(f => f.kind === 'entrance' && /main/i.test(f.label ?? '')) ?? v.features.find(f => f.kind === 'entrance')
    return e ? [e.x, e.y] : [W / 2, H]
  })()
  // Tables pop in from the stage outwards
  const popRank = useMemo(() => {
    const st = v.features.find(f => f.kind === 'stage')
    const [sx, sy] = st ? [st.x + (st.w ?? 0) / 2, st.y + (st.h ?? 0)] : [W / 2, 0]
    return Object.fromEntries([...v.tables].sort((a, b) => Math.hypot(a.x - sx, a.y - sy) - Math.hypot(b.x - sx, b.y - sy)).map((t, i) => [t.id, i]))
  }, [v.tables, v.features, W])

  // Motion moments, all on `transform` (dots keep their final cx/cy; a translate carries them there).
  //  - Re-plan (the 6 PM moment): moved guests glide along a soft arc, 30 ms apart, leaving a fading trail;
  //    new guests walk in from the main entrance; everyone else stays still and steps back. Under 1.6 s.
  //  - First plan: guests stream in from the main entrance, family by family, front tables first. Under 2 s.
  //  Reduced motion: instant swap; the highlight rings do the telling.
  useLayoutEffect(() => {
    if (!plan || plan.version === shown.current) return
    shown.current = plan.version
    if (!dotLayer.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const tl = gsap.timeline()
    const els = [...dotLayer.current.querySelectorAll<SVGCircleElement>('circle[data-key]')]
    const fly = (el: SVGCircleElement, x0: number, y0: number, delay: number, dur: number, ease: string, trail = false) => {
      const x1 = +el.getAttribute('cx')!, y1 = +el.getAttribute('cy')!
      const len = Math.hypot(x1 - x0, y1 - y0) || 1, bend = 0.22 * len
      const cx = (x0 + x1) / 2 - ((y1 - y0) / len) * bend, cy = (y0 + y1) / 2 + ((x1 - x0) / len) * bend
      const put = (t: number) => {
        const x = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1, y = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y1
        el.setAttribute('transform', `translate(${x - x1} ${y - y1})`)
      }
      put(0)
      const o = { t: 0 }
      tl.to(o, { t: 1, duration: dur, ease, onUpdate: () => put(o.t), onComplete: () => el.removeAttribute('transform') }, delay)
      if (trail && trailLayer.current) {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
        path.setAttribute('d', `M${x0} ${y0} Q${cx} ${cy} ${x1} ${y1}`)
        path.setAttribute('class', 'trail')
        trailLayer.current.appendChild(path)
        const L = path.getTotalLength()
        tl.fromTo(path, { strokeDasharray: L, strokeDashoffset: L, opacity: 0.9 }, { strokeDashoffset: 0, duration: dur, ease }, delay)
          .to(path, { opacity: 0, duration: 0.5, ease: 'power1.out', onComplete: () => path.remove() }, delay + dur)
      }
    }
    const walkIn = (el: SVGCircleElement, delay: number, dur: number) => {
      tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.2, ease: 'none' }, delay)
      fly(el, door[0], door[1], delay, dur, 'power2.out')
    }

    if (plan.kind === 'replan' && plan.diff && prevPlan) {
      const moved = new Set(plan.diff.moved.map(m => m[0]))
      const added = new Set(plan.diff.added)
      let mi = 0, ai = 0
      for (const el of els) {
        const [gid, k] = el.dataset.key!.split('+')
        const old = prevPlan.seats[gid]
        if (moved.has(gid) && old && tablesById[old[0]]) {
          const [x0, y0] = seatXY(tablesById[old[0]], old[1] + (+k || 0))
          fly(el, x0, y0, 0.03 * mi++, 0.8, 'power3.inOut', !k)
        } else if (added.has(gid)) {
          walkIn(el, 0.35 + 0.03 * ai++, 0.8)
        }
      }
    } else if (!prevPlan) {
      const order: string[] = []
      const byHome = new Map<string, SVGCircleElement[]>()
      for (const el of [...els].sort((a, b) => +a.getAttribute('cy')! - +b.getAttribute('cy')!)) {
        const h = guests?.[el.dataset.key!.split('+')[0]]?.household ?? el.dataset.key!
        if (!byHome.has(h)) { byHome.set(h, []); order.push(h) }
        byHome.get(h)!.push(el)
      }
      order.forEach((h, i) => byHome.get(h)!.forEach(el => walkIn(el, 0.15 + (i / order.length) * 0.95, 0.7)))
    }
    return () => { tl.progress(1).kill() }   // interrupted (new plan, unmount): jump to the end state
  }, [plan, prevPlan, tablesById])  // eslint-disable-line react-hooks/exhaustive-deps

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
      <svg ref={svg} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} preserveAspectRatio="xMidYMid meet"
           onPointerDown={panDown}
           onPointerMove={e => { move(e); panMove(e) }} onPointerUp={e => { end(); panUp(e) }} onPointerCancel={e => { end(); panUp(e) }}
           onClickCapture={e => { if (suppressClick.current) { e.stopPropagation(); e.preventDefault() } }}
           onClick={() => { onSelectTable?.(null); setSel(null) }}
           role="img" aria-label={`${v.name || 'Venue'} map with ${v.tables.length} tables`}>
        <defs>
          <DotPatterns />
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
            <g key={t.id} style={{ '--i': popRank[t.id] ?? i } as React.CSSProperties} className={`table${selected ? ' is-selected' : ''}${focusTables && !selected ? ' table-dim' : ''}`}
               tabIndex={editing ? -1 : 0} role="button" aria-label={label} aria-pressed={selected}
               onPointerDown={e => startDrag(e, { kind: 'table', i }, [t.x, t.y])}
               onPointerEnter={e => enterTable(e, t.id)} onPointerLeave={leaveTable}
               onClick={e => { e.stopPropagation(); if (!editing) onSelectTable?.(selectedTable === t.id ? null : t.id) }}
               onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectTable?.(t.id) } }}>
              <circle cx={t.x} cy={t.y} r={SEAT_R + 0.75} className="table-hit" />
              {s && <circle cx={t.x} cy={t.y} r={SEAT_R + 0.62} className="warm-ring" style={{ stroke: warmColor(s.warmth) }} />}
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

        {showDots && focusG && <Threads focus={focusG} dots={dots} guests={guests!} rules={rules ?? []} adj={derived.adjacency} />}
        <g ref={trailLayer} className="trails" />
        <g ref={dotLayer} className={`dots${highlight?.size && !family ? ' hl-mode' : ''}`}>
          {dots.map(d => (
            <circle key={d.key} data-key={d.key} cx={d.x} cy={d.y} r={DOT_R}
                    style={!d.ghost && symbolOf(d.g) ? { fill: `url(#dp-${d.g.side || 'none'}-${symbolOf(d.g)})` } : undefined}
                    onPointerEnter={e => { if (e.pointerType === 'mouse') setHoverG(d.g.id) }} onPointerLeave={() => setHoverG(null)}
                    className={`dot side-${d.g.side || 'none'}${d.ghost ? ' dot-ghost' : ''}${highlight?.has(d.g.id) ? ' dot-hl' : ''}${selectedGuest === d.g.id ? ' dot-sel' : ''}${focused(d) ? '' : ' dot-dim'}`}
                    onClick={e => { e.stopPropagation(); onSelectGuest?.(d.g.id, (e.target as Element).getBoundingClientRect()) }}>
              {!d.ghost && <title>{d.g.name}{d.g.relation ? `, ${d.g.relation}` : ''}</title>}
            </circle>
          ))}
        </g>
      </svg>
      {!editing && <Couple venue={v} toPx={toPx} k={k} celebrate={plan?.status === 'ok' ? plan.version : undefined} />}
      {!editing && !dim && (
        <div className="map-zoom" role="group" aria-label="Zoom">
          <button className="btn" aria-label="Zoom in" onClick={() => zoomAt(0.7, vb.x + vb.w / 2, vb.y + vb.h / 2)}>+</button>
          <button className="btn" aria-label="Zoom out" onClick={() => zoomAt(1 / 0.7, vb.x + vb.w / 2, vb.y + vb.h / 2)} disabled={!view}>−</button>
          <button className="btn" onClick={() => setView(null)} disabled={!view}>Fit to screen</button>
        </div>
      )}
      {hoverT && !editing && tablesById[hoverT] && (
        <TableCard t={tablesById[hoverT]} s={derived.tables[hoverT]} plan={plan} guests={guests} at={toPx(tablesById[hoverT].x, tablesById[hoverT].y)}
                   r={(SEAT_R + 0.8) * k} boxW={box.w} />
      )}
    </div>
  )
}

/** Thin threads from the focused guest to the rest of their family, and a dashed line to anyone
 *  they must be kept apart from, labelled with the real table distance. */
function Threads({ focus, dots, guests, rules, adj }: {
  focus: string; dots: { key: string; x: number; y: number; g: Guest; ghost: boolean; tid: string }[]
  guests: Record<string, Guest>; rules: SavedRule[]; adj: Record<string, string[]>
}) {
  const at = Object.fromEntries(dots.filter(d => !d.ghost).map(d => [d.g.id, d]))
  const me = at[focus]
  if (!me) return null
  const fam = dots.filter(d => !d.ghost && d.g.household === guests[focus]?.household && d.g.id !== focus)
  const apart = [...new Set(rules.filter(r => r.type === 'keep_apart' && r.guests.includes(focus)).flatMap(r => r.guests))]
    .filter(id => id !== focus && at[id])
  const curve = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    `M${a.x} ${a.y} Q${(a.x + b.x) / 2 + (b.y - a.y) * 0.15} ${(a.y + b.y) / 2 - (b.x - a.x) * 0.15} ${b.x} ${b.y}`
  return (
    <g className="threads" aria-hidden="true">
      {fam.map(d => <path key={d.key} d={curve(me, d)} className="thread" />)}
      {apart.map(id => {
        const o = at[id], n = hops(adj, me.tid, o.tid)
        return (
          <g key={id}>
            <path d={`M${me.x} ${me.y} L${o.x} ${o.y}`} className="apart-line" />
            {n > 0 && <text x={(me.x + o.x) / 2} y={(me.y + o.y) / 2 - 0.5} className="apart-label">kept {n} {n === 1 ? 'table' : 'tables'} apart</text>}
          </g>
        )
      })}
    </g>
  )
}

/** Hover card for a table: warmth, families, and why they are here, from the plan's own reasons. */
function TableCard({ t, s, plan, guests, at, r, boxW }: {
  t: Table; s: Derived['tables'][string] | undefined; plan?: Plan | null; guests?: Record<string, Guest>
  at: number[]; r: number; boxW: number
}) {
  const ids = plan?.status === 'ok' ? plan.tables[t.id] ?? [] : []
  const fams = new Map<string, string[]>()
  for (const id of ids) { const g = guests?.[id]; if (g) fams.set(g.household, [...(fams.get(g.household) ?? []), g.name.split(' ')[0]]) }
  const count = (code: string) => ids.filter(id => plan!.reasons[id]?.some(x => x.code === code)).length
  const why = plan?.status === 'ok' ? [
    count('WARM_PRIORITY') && `${count('WARM_PRIORITY')} seated here for warmth`,
    count('ON_RAMP') && `${count('ON_RAMP')} on the ramp path`,
    count('RULE') && `${count('RULE')} placed by your rules`,
  ].filter(Boolean) as string[] : []
  const facts = s ? [s.warm ? 'near a heater' : s.cold ? 'draughty' : '', s.accessible ? 'on the ramp path' : '', s.noise > 5 ? 'close to a speaker' : ''].filter(Boolean) : []
  const right = at[0] + r + 300 < boxW
  return (
    <div className="table-card" style={{ left: right ? at[0] + r : at[0] - r, top: at[1], translate: right ? '0 -50%' : '-100% -50%' }} role="tooltip">
      <p className="tc-head"><strong>Table {t.label}</strong>{s && <span>warmth {Math.round(s.warmth)}/10</span>}</p>
      {facts.length > 0 && <p className="small muted">{facts.join(' · ')}</p>}
      {fams.size > 0 && (
        <ul className="tc-fams">
          {[...fams].map(([h, names]) => <li key={h}><span>{h.replace(/ family$/, '')}</span> <span className="faint">{names.join(', ')}</span></li>)}
        </ul>
      )}
      {why.length > 0 ? <p className="small tc-why">{why.join(' · ')}</p> : ids.length > 0 && <p className="small faint">Seated with their families</p>}
      {!ids.length && <p className="small faint">{plan ? 'Nobody here in this plan.' : 'Plan seating to fill it.'}</p>}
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
function Couple({ venue, toPx, k, celebrate }: { venue: Venue; toPx: (x: number, y: number) => number[]; k: number; celebrate?: number }) {
  const f = venue.features.find(x => x.kind === 'stage' && x.w && x.h)
  if (!f || !k) return null
  const w = Math.min(9, f.w! * 0.55) * k, h = w * 182 / 240
  const [cx, bottom] = toPx(f.x + f.w! / 2, f.y + f.h! + 0.15)
  const left = cx - w / 2, top = bottom - h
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
