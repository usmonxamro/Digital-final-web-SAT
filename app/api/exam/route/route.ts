import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { verifySession, SESSION_COOKIE } from '@/lib/auth'
import { supabaseAdmin } from '@/lib/supabase'
import { isCorrectAnswer, type Question } from '@/lib/test-data'
import { cleanCutoffs, cleanRoutes, routeFor, type ModuleLevel } from '@/lib/adaptive'
import { publicQuestion } from '@/lib/question-row'

/**
 * Adaptive mocks: called when a student submits Module 1 of a section. The server grades it, picks the
 * easy or hard Module 2, writes that choice on the start record (once: a second call cannot change it)
 * and returns only the chosen module's questions, without answer keys.
 */
export async function POST(req: NextRequest) {
  const session = verifySession((await cookies()).get(SESSION_COOKIE)?.value)
  if (!session) return NextResponse.json({ error: 'Kirish talab qilinadi.' }, { status: 401 })

  const body = await req.json().catch(() => null)
  const startId = typeof body?.startId === 'string' && /^[0-9a-f-]{36}$/i.test(body.startId) ? body.startId : null
  const kind = body?.kind === 'reading' || body?.kind === 'math' ? (body.kind as 'reading' | 'math') : null
  const items: unknown = body?.items
  if (!startId || !kind || !Array.isArray(items) || items.length > 60) {
    return NextResponse.json({ error: "Noto'g'ri so'rov." }, { status: 400 })
  }

  try {
    const supabase = supabaseAdmin()
    const { data: start } = await supabase.from('mock_starts').select('*').eq('id', startId).maybeSingle()
    if (!start || start.user_id !== session.userId || start.graded_at) {
      return NextResponse.json({ error: 'Imtihon topilmadi.' }, { status: 403 })
    }
    const label = start.test_label as string
    const { data: cfg } = await supabase.from('test_configs').select('*').eq('test_label', label).maybeSingle()
    if (!cfg?.adaptive) return NextResponse.json({ error: 'Bu mock adaptiv emas.' }, { status: 400 })

    const { data: rows, error } = await supabase
      .from('questions')
      .select('*')
      .eq('test_label', label)
      .eq('kind', kind)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
    if (error) throw new Error(error.message)

    let level: ModuleLevel | undefined = cleanRoutes(start.routes)[kind]
    if (!level) {
      const m1 = new Map((rows ?? []).filter((r) => r.module_number === 1).map((r) => [r.id as string, r]))
      let correct = 0
      for (const it of items as { qid?: unknown; answer?: unknown }[]) {
        const row = typeof it?.qid === 'string' ? m1.get(it.qid) : undefined
        if (!row) continue
        m1.delete(row.id) // every question counts once
        const answer = typeof it.answer === 'string' ? it.answer.slice(0, 12) : ''
        const q = { type: row.type, correct: row.correct ?? undefined, correctValue: row.correct_value ?? undefined } as Question
        if (answer && isCorrectAnswer(q, answer)) correct++
      }
      level = routeFor(correct, cleanCutoffs(cfg.adaptive_cutoffs)[kind])
      // Merge in the database, only if this section has no route yet (two parallel calls cannot disagree).
      const { data: saved, error: saveErr } = await supabase.rpc('set_mock_route', { p_start: startId, p_kind: kind, p_level: level })
      if (saveErr) throw new Error(saveErr.message)
      level = cleanRoutes(saved)[kind]
      if (!level) throw new Error('route not saved')
    }

    const questions = (rows ?? []).filter((r) => r.module_number === 2 && r.module_level === level).map(publicQuestion)
    if (questions.length === 0) return NextResponse.json({ error: "Keyingi modul savollari hali yuklanmagan." }, { status: 409 })
    // The chosen level is not told to the student during the exam.
    return NextResponse.json({ questions: questions.map((q) => ({ ...q, moduleLevel: undefined })) })
  } catch (e) {
    console.error('exam/route:', e)
    return NextResponse.json({ error: "Server xatosi. Qayta urinib ko'ring." }, { status: 503 })
  }
}
