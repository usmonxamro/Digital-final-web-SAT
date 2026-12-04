import { randomInt } from 'crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { courseGroups, groupBySlug } from '@/lib/course-groups'

/**
 * One shared JOIN CODE per course group (e.g. NOYABR-TGHS9G). The teacher gives it to the whole
 * Telegram group; each student types it once on the site (Kurslar → Kod bilan qo'shilish) and the
 * membership is stored on their account — they are never asked again.
 *
 * Stored in `course_group_codes` (v75). Regenerating a code stops NEW students from using the old
 * one; students who already joined keep their access.
 */

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // no 0/O, 1/I/L — easy to read from a chat message
const PREFIX: Record<string, string> = { nov: 'NOYABR', dec: 'DEKABR' }

const MONTHS: [RegExp, string][] = [
  [/jan|yanvar/, 'YANVAR'], [/feb|fevral/, 'FEVRAL'], [/mar|mart/, 'MART'], [/apr/, 'APREL'], [/may/, 'MAY'],
  [/jun|iyun/, 'IYUN'], [/jul|iyul/, 'IYUL'], [/aug|avg|avgust/, 'AVGUST'], [/sep|sentabr/, 'SENTABR'],
  [/oct|okt/, 'OKTABR'], [/nov|noyabr/, 'NOYABR'], [/dec|dek/, 'DEKABR'],
]

/** Short, chat-friendly code prefix: "sat-march-800-800" → "MART" (the slug itself never changes). */
export function codePrefix(slug: string): string {
  if (PREFIX[slug]) return PREFIX[slug]
  const words = slug.split('-').filter((w) => w && w !== 'sat' && !/^\d+$/.test(w))
  for (const w of words) for (const [re, name] of MONTHS) if (new RegExp(`^(?:${re.source})`).test(w)) return name
  return (words[0] ?? slug.replace(/-/g, '')).slice(0, 8).toUpperCase()
}

export function newJoinCode(slug: string): string {
  let tail = ''
  for (let i = 0; i < 6; i++) tail += ALPHABET[randomInt(ALPHABET.length)]
  return `${codePrefix(slug)}-${tail}`
}

/** "  noyabr – tghs9g " → "NOYABR-TGHS9G" */
export function normalizeJoinCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\s+/g, '')
}

export type GroupCodeRow = { group_slug: string; code: string; active: boolean }

// The prefix may itself contain dashes (older codes were built from the slug: SAT-MARCH-800-800-4QFDVD),
// so only the LAST dash-separated part is the random tail.
const JOIN_RE = /^[A-Z0-9][A-Z0-9-]{1,23}-[A-Z0-9]{4,12}$/

/** Which group (if any) this shared code opens. Inactive codes open nothing. */
export async function groupForJoinCode(
  supabase: SupabaseClient,
  raw: string,
): Promise<{ slug: string } | 'missing-table' | null> {
  const code = normalizeJoinCode(raw)
  if (!JOIN_RE.test(code)) return null
  let { data, error } = await supabase.from('course_group_codes').select('group_slug, active').eq('code', code).maybeSingle()
  if (error) return error.code === '42P01' || error.code === 'PGRST205' ? 'missing-table' : null
  if (!data) {
    // The long spelling of a code that was later shortened (same tail, slug as prefix) keeps working.
    const cut = code.lastIndexOf('-')
    const group = courseGroups().find((g) => g.slug.toUpperCase() === code.slice(0, cut))
    if (group) {
      const row = await supabase.from('course_group_codes').select('group_slug, active, code').eq('group_slug', group.slug).maybeSingle()
      if (row.data && String(row.data.code).endsWith(code.slice(cut))) data = row.data
    }
  }
  if (!data || !data.active || !groupBySlug(data.group_slug as string)) return null
  return { slug: data.group_slug as string }
}

/** Insert a fresh code for a group (retries on the very unlikely collision). */
export async function createJoinCode(supabase: SupabaseClient, slug: string, active = true) {
  for (let i = 0; i < 5; i++) {
    const code = newJoinCode(slug)
    const { error } = await supabase
      .from('course_group_codes')
      .upsert({ group_slug: slug, code, active, updated_at: new Date().toISOString() }, { onConflict: 'group_slug' })
    if (!error) return { code, error: null }
    if (error.code !== '23505') return { code: null, error }
  }
  return { code: null, error: { message: 'collision' } }
}
