import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Per-question video explanations: a question gets a slice (start..end) of a long YouTube walkthrough.
 * A slice recorded for one question also serves:
 *  - the very same question in another mock ('same'),
 *  - its twins — same question, other numbers ('twin'): either the same family (review mocks / twins)
 *    or the same «shape» (text with every number replaced by #, see questions.shape_hash).
 */

export type Relation = 'self' | 'same' | 'twin'

export type Segment = {
  id: string
  question_id: string
  test_label: string
  q_label: string | null
  video_id: string
  start_sec: number
  end_sec: number
  updated_at?: string
}

export type Resolved = { segment: Segment; relation: Relation }

/** Free tier: how many different explanation slices a day. PRO / course students: unlimited. */
export const FREE_VIDEOS_PER_DAY = 3

type QRow = {
  id: string
  family_id: string | null
  shape_hash: string | null
  test_label: string | null
  kind: string | null
  image: string | null
  passage: string | null
  prompt: string | null
  equations: unknown
  choices: unknown
}

const Q_COLS = 'id, family_id, shape_hash, test_label, kind, image, passage, prompt, equations, choices'
const SEG_COLS = 'id, question_id, test_label, q_label, video_id, start_sec, end_sec, updated_at'

const familyOf = (r: QRow) => r.family_id || r.id

/** Whitespace-free, lower-cased text of a question — equal means «the very same question». */
function exactText(r: QRow): string {
  const eq = Array.isArray(r.equations) ? (r.equations as unknown[]).join('|') : ''
  const ch = Array.isArray(r.choices)
    ? (r.choices as { id?: string; text?: string }[]).map((c) => `${c?.id ?? ''}:${c?.text ?? ''}`).join('|')
    : ''
  return `${r.passage ?? ''}|${r.prompt ?? ''}|${eq}|${ch}`.toLowerCase().replace(/\s+/g, '')
}

/**
 * A shape match alone is trusted unless both questions have *different* figures and a short, generic
 * prompt («In the figure, what is x?») — there the figure is the question, so we don't guess.
 */
function shapeTrusted(a: QRow, b: QRow): boolean {
  if (!a.image || !b.image || a.image === b.image) return true
  return (a.prompt ?? '').replace(/\s+/g, '').length >= 80
}

async function chunked<T>(ids: string[], run: (part: string[]) => PromiseLike<{ data: T[] | null }>): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await run(ids.slice(i, i + 100))
    out.push(...(data ?? []))
  }
  return out
}

/** For each question id: the best explanation slice available for it, if any. */
export async function resolveQuestionVideos(supabase: SupabaseClient, questionIds: string[]): Promise<Map<string, Resolved>> {
  const result = new Map<string, Resolved>()
  const ids = [...new Set(questionIds.filter((x) => /^[0-9a-f-]{36}$/i.test(x)))]
  if (ids.length === 0) return result

  const rows = await chunked<QRow>(ids, (p) => supabase.from('questions').select(Q_COLS).in('id', p))
  if (rows.length === 0) return result

  // Relatives: same family (incl. the family root itself) or same shape.
  const fams = [...new Set(rows.map(familyOf))]
  const shapes = [...new Set(rows.map((r) => r.shape_hash).filter(Boolean) as string[])]
  const [byFamily, byRoot, byShape] = await Promise.all([
    chunked<QRow>(fams, (p) => supabase.from('questions').select(Q_COLS).in('family_id', p)),
    chunked<QRow>(fams, (p) => supabase.from('questions').select(Q_COLS).in('id', p)),
    chunked<QRow>(shapes, (p) => supabase.from('questions').select(Q_COLS).in('shape_hash', p)),
  ])
  const pool = new Map<string, QRow>()
  for (const r of [...rows, ...byFamily, ...byRoot, ...byShape]) pool.set(r.id, r)

  const segs = await chunked<Segment>([...pool.keys()], (p) => supabase.from('question_videos').select(SEG_COLS).in('question_id', p))
  if (segs.length === 0) return result
  const segOf = new Map(segs.map((s) => [s.question_id, s]))
  const withSeg = [...pool.values()].filter((r) => segOf.has(r.id))

  for (const q of rows) {
    const own = segOf.get(q.id)
    if (own) {
      result.set(q.id, { segment: own, relation: 'self' })
      continue
    }
    const qText = exactText(q)
    let best: { score: number; r: Resolved; at: string } | null = null
    for (const c of withSeg) {
      if (c.id === q.id) continue
      const sameFamily = familyOf(c) === familyOf(q)
      const sameShape = !!q.shape_hash && c.shape_hash === q.shape_hash && (c.kind ?? '') === (q.kind ?? '') && shapeTrusted(q, c)
      if (!sameFamily && !sameShape) continue
      const same = exactText(c) === qText && (c.image ?? '') === (q.image ?? '')
      const score = (same ? 20 : 0) + (sameFamily ? 10 : 0) + (sameShape ? 5 : 0)
      const seg = segOf.get(c.id)!
      const at = seg.updated_at ?? ''
      if (!best || score > best.score || (score === best.score && at > best.at)) {
        best = { score, r: { segment: seg, relation: same ? 'same' : 'twin' }, at }
      }
    }
    if (best) result.set(q.id, best.r)
  }
  return result
}

/** Today in Tashkent, YYYY-MM-DD (the views table counts per local day). */
export function tashkentToday(): string {
  return new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10)
}
