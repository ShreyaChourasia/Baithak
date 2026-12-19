import type { Guest, Plan, Venue } from '../api'

/** Tables in venue order, each with its guests in seat order. */
export function chart(plan: Plan, venue: Venue, guests: Record<string, Guest>) {
  return venue.tables
    .map(t => ({ label: t.label || t.id, people: (plan.tables[t.id] ?? []).map(id => guests[id]).filter(Boolean) }))
    .filter(t => t.people.length)
}

/** Caterer CSV: one row per seated guest, with the table and dietary needs. Quotes every field. */
export function catererCsv(plan: Plan, venue: Venue, guests: Record<string, Guest>): string {
  const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`
  const rows = chart(plan, venue, guests).flatMap(t => t.people.map(g => [t.label, g.name, g.dietary || 'not given', g.side, g.age ?? '']))
  return [['Table', 'Guest', 'Dietary', 'Side', 'Age'], ...rows].map(r => r.map(q).join(',')).join('\r\n') + '\r\n'
}
