import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { requireAdmin } from '@/lib/admin-auth'
import { adminErrorResponse } from '@/lib/admin-errors'
import { fetchAll } from '@/lib/db-paginate'
import type { BankRow } from '@/app/api/admin/question-bank/items/route'

/**
 * GET → the WHOLE book bank in one response (~2,100 rows, under a megabyte of JSON).
 *
 * «Kitob ko'rinishi» loads this once and then scrolls like a PDF: no page-by-page waiting,
 * and every filter / search after that is instant, in the browser. Admin only.
 */
export async function GET() {
  try {
    await requireAdmin()
  } catch (e) {
    return adminErrorResponse(e)
  }
  const supabase = supabaseAdmin()
  const { data, error } = await fetchAll<BankRow>((from, to) =>
    supabase
      .from('question_bank')
      .select(
        'id, source_id, domain, topic, topic_code, number, difficulty, type, prompt, equations, image, choices, correct, correct_value, explanation, needs_check, note',
      )
      .order('domain')
      .order('topic_code')
      .order('number')
      .range(from, to),
  )
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Topic list for the side rail, in the same order the questions come in.
  const topics: { domain: string; code: string; topic: string; count: number; firstId: string }[] = []
  const seen = new Map<string, (typeof topics)[number]>()
  let needsCheck = 0
  for (const r of data) {
    if (r.needs_check) needsCheck++
    const k = `${r.domain}|${r.topic_code}`
    let t = seen.get(k)
    if (!t) {
      t = { domain: r.domain, code: r.topic_code, topic: r.topic, count: 0, firstId: r.id }
      seen.set(k, t)
      topics.push(t)
    }
    t.count++
  }
  return NextResponse.json({ rows: data, topics, total: data.length, needsCheck })
}
