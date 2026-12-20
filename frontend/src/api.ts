export type Guest = {
  id: string; name: string; household: string; side: string; age: number | null; relation: string
  tags: string[]; dietary: string; language: string; rsvp: string; party_size: number
}
export type Table = { id: string; x: number; y: number; capacity: number; label: string }
export type Feature = { kind: string; x: number; y: number; w?: number; h?: number; label?: string; points?: number[][] | null }
export type Venue = { name: string; width: number; height: number; ramp_reach: number; tables: Table[]; features: Feature[] }
export type TableScore = { warmth: number; noise: number; accessible: boolean; access: number; stage_view: number; warm: boolean; cold: boolean }
export type Derived = { tables: Record<string, TableScore>; adjacency: Record<string, string[]>; heat: { cols: number; rows: number; values: number[] } }
export type Reason = { code: string; [k: string]: unknown }
export type Plan = {
  version: number; kind: string; created_at?: number; status: 'ok' | 'conflict' | 'no_seats' | 'timeout'; message: string; basic_plan?: boolean
  table_of: Record<string, string>; seats: Record<string, [string, number]>; tables: Record<string, string[]>
  reasons: Record<string, Reason[]>; scores: Record<string, number>; rules_satisfied: [number, number]
  conflicts: { key: string; text: string; relax: { action: string; label: string }[] }[]
  rule_status: Record<string, boolean>
  story?: string[]
  held?: Record<string, number>
  rule_proof?: Record<string, string>
  solve_ms: number; diff: { added: string[]; removed: string[]; moved: [string, string, string][]; rules_broken: number } | null
}
export type Weights = { warmth: number; quiet: number; groups: number; side_mix: number; vip_stage: number; keep_apart: number
  washroom: number; elder_stage: number; buffet_calm: number }
export type SavedRule = { id: string; type: string; guests: string[]; tables: string[]; hard: boolean; strict: boolean; side: string | null; source_text: string; text: string }
export type Candidate = { id: string; label: string; detail: string; score: number; members?: string[] }
export type Slot = { mention: string; kind: 'guest' | 'group'; candidates: Candidate[]; selected: string[] }
export type Draft = { type: string; hard: boolean; strict: boolean; side: string | null; tables: string[]; slots: Slot[]; source_text: string }
export type Parsed = { draft?: Draft; summary?: string; missing?: string[]; ai: boolean; ai_note: string | null; error?: string }
export type WeddingEvent = {
  id: string; token: string; name: string; guests: Guest[]; venue: Venue; rules: SavedRule[]; weights: Weights
  locks: Record<string, string>; hold_late?: boolean; plans: Plan[]; derived: Derived; steps: { id: string; label: string }[]
}
export type FindResult = {
  wedding: string; ready: boolean; matches: { name: string; family: string; table: string; table_id: string }[]
  venue: { width: number; height: number; tables: { id: string; label: string; x: number; y: number }[]; features: Feature[] }
}
export type MoveCheck = { broken: string[]; full: boolean; table: string; guest: string }
export type Run = { id: string; step: string; status: 'running' | 'done' | 'error'; error: string | null; plan: Plan | null; timings?: Record<string, number> }
export type ImportIssue = { row: number; name?: string; message: string }
export type ImportResult = { event: WeddingEvent | null; guests: Guest[]; errors: ImportIssue[]; warnings: ImportIssue[] }

// Empty locally (Vite proxies /api); the API Gateway URL in the Amplify build.
const API_BASE = (import.meta.env.VITE_API_BASE ?? "").replace(/\/$/, "")

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${API_BASE}/api${path}`, init)
  } catch {
    throw new Error("Can't reach the planner server. Check that it's running and try again.")
  }
  const body = res.headers.get('content-type')?.includes('json') ? await res.json().catch(() => null) : await res.text()
  if (!res.ok) throw new Error(body?.detail ?? `The server said ${res.status}. Try again.`)
  return body as T
}

const json = (method: string, body: unknown): RequestInit => ({
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})

export const api = {
  demo: (play = false) => call<WeddingEvent>(`/events/demo${play ? '?play=true' : ''}`, { method: 'POST' }),
  demoVenue: () => call<{ venue: Venue; derived: Derived }>('/demo-venue'),
  upload: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return call<ImportResult>('/events', { method: 'POST', body: form })
  },
  event: (id: string) => call<WeddingEvent>(`/events/${id}`),
  putVenue: (id: string, venue: Venue) => call<{ venue: Venue; derived: Derived; notice?: string | null }>(`/events/${id}/venue`, json('PUT', { venue })),
  putWeights: (id: string, w: Weights) => call<Weights>(`/events/${id}/weights`, json('PUT', w)),
  parseRule: (id: string, text: string) => call<Parsed>(`/events/${id}/rules/parse`, json('POST', { text })),
  previewRule: (id: string, draft: Draft) => call<{ summary: string; missing: string[] }>(`/events/${id}/rules/preview`, json('POST', { draft })),
  addRule: (id: string, draft: Draft) => call<SavedRule[]>(`/events/${id}/rules`, json('POST', { draft })),
  patchRule: (id: string, rid: string, patch: Partial<SavedRule>) => call<SavedRule[]>(`/events/${id}/rules/${rid}`, json('PATCH', patch)),
  deleteRule: (id: string, rid: string) => call<SavedRule[]>(`/events/${id}/rules/${rid}`, { method: 'DELETE' }),
  rsvp: (id: string, guest_ids: string[], rsvp: string) => call<{ changed: number; guests: Guest[] }>(`/events/${id}/rsvp`, json('POST', { guest_ids, rsvp })),
  holdLate: (id: string, on: boolean) => call<{ on: boolean }>(`/events/${id}/hold-late`, json('PUT', { on })),
  runtime: () => call<{ where: 'local' | 'aws'; bedrock: boolean }>(`/runtime`),
  search: (id: string, q: string) => call<{ id: string; name: string; detail: string; table: string | null }[]>(`/events/${id}/search?q=${encodeURIComponent(q)}`),
  why: (id: string, gid: string) => call<{ line: string | null }>(`/events/${id}/why/${gid}`),
  plan: (id: string, stable = false) => call<Run>(`/events/${id}/plan`, json('POST', { stable })),
  run: (id: string) => call<Run>(`/runs/${id}`),
  find: (token: string, q: string) => call<FindResult>(`/find/${encodeURIComponent(token)}?q=${encodeURIComponent(q)}`),
  exportCsv: (id: string) => call<string>(`/events/${id}/export.csv`),
  checkMove: (id: string, guest_id: string, table: string) => call<MoveCheck>(`/events/${id}/check-move`, json('POST', { guest_id, table })),
  lock: (id: string, guest_id: string, table: string | null) => call<{ locks: Record<string, string> }>(`/events/${id}/locks`, json('PUT', { guest_id, table })),
}
