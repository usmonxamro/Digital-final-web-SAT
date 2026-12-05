import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { verifySession, SESSION_COOKIE } from '@/lib/auth'
import { supabaseAdmin } from '@/lib/supabase'
import { isCorrectAnswer, type Question } from '@/lib/test-data'
import { cleanThreshold, routeFor, type Route } from '@/lib/scoring'

type Kind = 'reading' | 'math'

/**
 * Adaptive routing, decided ON THE SERVER right after Module 1 (like Bluebook):
 * counts the student's correct Module 1 answers against the hidden answer key and
 * picks the harder (module 2) or the easier (module 3 = "2-modul, oson") Module 2.
 *
 * The decision is stored on the start (mock_starts.routes) and is final: asking
 * again returns the same route, and grading scores the section on that route.
 * The answer key itself is never sent back — only "hard" / "easy".
 */
export async function POST(req: NextRequest) {
  const session = verifySession((await cookies()).get(SESSION_COOKIE)?.value)
  if (!session) return NextResponse.json({ error: 'Kirish talab qilinadi.' }, { status: 401 })

  const body = await req.json().catch(() => null)
  const kind: Kind | null = body?.kind === 'reading' || body?.kind === 'math' ? body.kind : null
  const startId = typeof body?.startId === 'string' && /^[0-9a-f-]{36}$/i.test(body.startId) ? body.startId : null
  const rawItems: unknown = body?.items
  if (!kind || !startId || !Array.isArray(rawItems) || rawItems.length > 60) {
    return NextResponse.json({ error: "Noto'g'ri so'rov." }, { status: 400 })
  }

  const supabase = supabaseAdmin()
  const { data: start } = await supabase.from('mock_starts').select('*').eq('id', startId).maybeSingle()
  if (!start || start.user_id !== session.userId) return NextResponse.json({ error: 'Imtihon topilmadi.' }, { status: 403 })

  const stored = (start.routes ?? {}) as Partial<Record<Kind, Route>>
  if (stored[kind] === 'hard' || stored[kind] === 'easy') return NextResponse.json({ route: stored[kind] })

  const label = start.test_label as string
  const [{ data: m1 }, { count: easyCount }, { data: cfg }] = await Promise.all([
    supabase
      .from('questions')
      .select('id, type, correct, correct_value')
      .eq('test_label', label)
      .eq('kind', kind)
      .eq('module_number', 1),
    supabase.from('questions').select('id', { count: 'exact', head: true }).eq('test_label', label).eq('kind', kind).eq('module_number', 3),
    supabase.from('test_configs').select('adaptive_threshold').eq('test_label', label).maybeSingle(),
  ])

  let route: Route = 'hard'
  if ((easyCount ?? 0) > 0) {
    const byId = new Map((m1 ?? []).map((r) => [r.id as string, r]))
    const seen = new Set<string>()
    let correct = 0
    for (const it of rawItems as Record<string, unknown>[]) {
      const qid = typeof it?.qid === 'string' ? it.qid : ''
      const row = byId.get(qid)
      if (!row || seen.has(qid)) continue
      seen.add(qid)
      const answer = typeof it.answer === 'string' && it.answer ? it.answer.slice(0, 12) : undefined
      const q = { type: row.type, correct: row.correct ?? undefined, correctValue: row.correct_value ?? undefined } as Question
      if (isCorrectAnswer(q, answer)) correct++
    }
    route = routeFor(kind, correct, cleanThreshold(cfg?.adaptive_threshold)?.[kind])
  }

  // Store once; if another tab stored a route meanwhile, that one wins.
  const next = { ...stored, [kind]: route }
  await supabase.from('mock_starts').update({ routes: next }).eq('id', startId).is('graded_at', null)
  const { data: after } = await supabase.from('mock_starts').select('routes').eq('id', startId).maybeSingle()
  const final = ((after?.routes ?? next) as Partial<Record<Kind, Route>>)[kind] ?? route
  return NextResponse.json({ route: final })
}
