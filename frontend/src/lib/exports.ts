import type { Guest, Plan, Venue } from '../api'

/** Tables in venue order, each with its guests in seat order. */
export function chart(plan: Plan, venue: Venue, guests: Record<string, Guest>) {
  return venue.tables
    .map(t => ({ label: t.label || t.id, people: (plan.tables[t.id] ?? []).map(id => guests[id]).filter(Boolean) }))
    .filter(t => t.people.length)
}
