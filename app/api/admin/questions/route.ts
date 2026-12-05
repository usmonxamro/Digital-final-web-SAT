import { NextRequest, NextResponse } from 'next/server'
import { invalidateMockPdf } from '@/lib/mock-pdf-cache'
import { supabaseAdmin } from '@/lib/supabase'
import { requireAdmin } from '@/lib/admin-auth'
import { adminErrorResponse } from '@/lib/admin-errors'
import { isMissingColumn } from '@/lib/db-columns'
import { validateQuestions } from '@/lib/admin-schema'
import type { Question, SectionKind } from '@/lib/test-data'
import { invalidateCounts } from '@/lib/mock-catalog'


export async function POST(req: NextRequest) {
  invalidateCounts()
  try {
    await requireAdmin()
  } catch (e) {
    return adminErrorResponse(e)
  }

  const body = await req.json().catch(() => null)
  const kind: SectionKind | undefined = body?.kind
  const questions: unknown = body?.questions
  const testLabel: string | null = body?.testLabel?.trim() || null
  const moduleNumberRaw = body?.moduleNumber
  const moduleNumber: 1 | 2 | null = moduleNumberRaw === 1 || moduleNumberRaw === 2 ? moduleNumberRaw : null
  const level: 'easy' | 'hard' | null = moduleNumber === 2 && (body?.moduleLevel === 'easy' || body?.moduleLevel === 'hard') ? body.moduleLevel : null
  // Rows that belong to this version of an adaptive Module 2 (plus unversioned leftovers of the same module).
  const levelFilter = level ? `module_level.eq.${level},module_level.is.null` : null
  // When true, first deletes any existing rows for this exact
  // (test_label, kind, module_number) group before inserting — used by the
  // "testni tahrirlash" flow to replace a single module's questions
  // wholesale instead of appending duplicates.
  const replace: boolean = body?.replace === true

  if (kind !== 'reading' && kind !== 'math') {
    return NextResponse.json({ error: "\"kind\" \"reading\" yoki \"math\" bo'lishi kerak." }, { status: 400 })
  }

  // Answers aren't required at import time — the admin panel's "Javob
  // kiritish" (answer-entry) mode fills them in afterward, question by
  // question, via PATCH on /api/admin/questions/[id]. Structural validity
  // (prompt, choices, a provided answer being a real A/B/C/D) is still checked.
  const errors = validateQuestions(questions, { requireAnswers: false })
  if (errors.length > 0) {
    return NextResponse.json({ error: errors[0].message, errors }, { status: 400 })
  }

  let supabase
  try {
    supabase = supabaseAdmin()
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Server sozlanmagan.' },
      { status: 503 },
    )
  }

  // Rewriting a module deletes its rows, and the answer keys live in those rows. Remember the old
  // keys (matched by the question's text) so a re-import without "correct" does not blank them.
  const normPrompt = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim()
  const oldKeys = new Map<string, { correct: string | null; correct_value: string | null }[]>()
  let replacedExisting = 0
  if (replace) {
    let oldQuery = supabase.from('questions').select('prompt, type, correct, correct_value, created_at').eq('kind', kind)
    oldQuery = testLabel ? oldQuery.eq('test_label', testLabel) : oldQuery.is('test_label', null)
    oldQuery = moduleNumber ? oldQuery.eq('module_number', moduleNumber) : oldQuery.is('module_number', null)
    if (levelFilter) oldQuery = oldQuery.or(levelFilter)
    const { data: oldRows } = await oldQuery.order('created_at', { ascending: true })
    for (const r of oldRows ?? []) {
      replacedExisting++
      if (!r.correct && !r.correct_value) continue
      const k = `${r.type ?? 'mcq'}\u0000${normPrompt(r.prompt)}`
      oldKeys.set(k, [...(oldKeys.get(k) ?? []), { correct: r.correct, correct_value: r.correct_value }])
    }
  }

  if (replace) {
    let delQuery = supabase.from('questions').delete().eq('kind', kind)
    delQuery = testLabel ? delQuery.eq('test_label', testLabel) : delQuery.is('test_label', null)
    delQuery = moduleNumber ? delQuery.eq('module_number', moduleNumber) : delQuery.is('module_number', null)
    if (levelFilter) delQuery = delQuery.or(levelFilter)
    const { error: delError } = await delQuery
    if (delError) {
      return NextResponse.json({ error: `Eski savollarni o'chirishda xatolik: ${delError.message}` }, { status: 500 })
    }
  }

  // Answer keys that come with the pasted JSON ("correct" / "correctValue") are saved as they are. A mock whose key is
  // missing (or that is taken from the Telegram bot's test) is filled in afterwards: by hand in "Javob kiritish", or
  // copied from the bot test chosen in the new-mock form.
  // Every row of this one INSERT would otherwise get the identical
  // `created_at` (Postgres now() is per-transaction), and the exam / admin
  // lists order by created_at — so ties came back in arbitrary order (and a
  // later UPDATE, e.g. saving answers, can move a row in the heap and
  // reshuffle it again). That is why questions (and the figures attached to
  // them) appeared under different numbers than in the pasted JSON. Stamp each
  // row with its own increasing timestamp so the JSON order is the order.
  const baseTime = Date.now()
  let keptKeys = 0
  const rows = (questions as Question[]).map((q, i) => {
    let correct: string | null = q.correct ?? null
    let correctValue: string | null = q.correctValue ?? null
    if (!correct && !correctValue) {
      const old = oldKeys.get(`${q.type ?? 'mcq'}\u0000${normPrompt(q.prompt)}`)?.shift()
      if (old) {
        correct = old.correct
        correctValue = old.correct_value
        keptKeys++
      }
    }
    return {
      created_at: new Date(baseTime + i).toISOString(),
      kind,
      type: q.type ?? 'mcq',
      difficulty: q.difficulty ?? null,
      domain: q.domain ?? null,
      passage: q.passage ?? null,
      underline: q.underline ?? null,
      prompt: q.prompt,
      equations: q.equations ?? null,
      image: q.image ?? null,
      choices: q.choices ?? null,
      correct,
      correct_value: correctValue,
      explanation: q.explanation ?? null,
      test_label: testLabel,
      module_number: moduleNumber,
      ...(level ? { module_level: level } : {}),
    }
  })
  const missingKeys = rows.filter((r) => !r.correct && !r.correct_value).length

  // Keep a question's saved block arrangement across JSON edits / re-imports.
  // Only sent when some question has one, so a database without the v36
  // `layout` column keeps working exactly as before.
  const withLayout = (questions as Question[]).some((q) => q.layout)
  const insertRows = withLayout
    ? rows.map((r, i) => ({ ...r, layout: (questions as Question[])[i].layout ?? null }))
    : rows
  let { data, error } = await supabase.from('questions').insert(insertRows).select('id')
  if (error && withLayout && isMissingColumn(error, 'layout')) {
    ;({ data, error } = await supabase.from('questions').insert(rows).select('id'))
  }

  if (error) {
    return NextResponse.json({ error: `Bazaga saqlashda xatolik: ${error.message}` }, { status: 500 })
  }

  await invalidateMockPdf(supabase, [testLabel])
  return NextResponse.json({ ok: true, inserted: data?.length ?? 0, keptKeys, missingKeys, replacedExisting })
}

export async function GET(req: NextRequest) {
  try {
    await requireAdmin()
  } catch (e) {
    return adminErrorResponse(e)
  }

  let supabase
  try {
    supabase = supabaseAdmin()
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Server sozlanmagan.' },
      { status: 503 },
    )
  }

  const testLabel = req.nextUrl.searchParams.get('testLabel')
  const kind = req.nextUrl.searchParams.get('kind')
  const moduleParam = req.nextUrl.searchParams.get('module')

  // Full-question lookup for one module (or one test's kind), used by the
  // admin panel to prefill a module's existing questions before editing —
  // includes the row id, since editing/deleting a single question uses it.
  if (kind === 'reading' || kind === 'math') {
    let query = supabase.from('questions').select('*').eq('kind', kind).order('created_at', { ascending: true }).order('id', { ascending: true })
    query = testLabel ? query.eq('test_label', testLabel) : query.is('test_label', null)
    if (moduleParam === '1' || moduleParam === '2') {
      query = query.eq('module_number', Number(moduleParam))
    }
    const levelParam = req.nextUrl.searchParams.get('level')
    if (levelParam === 'easy' || levelParam === 'hard') query = query.eq('module_level', levelParam)
    const { data, error } = await query
    if (error) {
      return NextResponse.json({ error: `Savollarni olishda xatolik: ${error.message}` }, { status: 500 })
    }
    const questions = (data ?? []).map((row) => ({
      id: row.id,
      type: row.type,
      difficulty: row.difficulty ?? undefined,
      domain: row.domain ?? undefined,
      passage: row.passage ?? undefined,
      underline: row.underline ?? undefined,
      prompt: row.prompt,
      equations: row.equations ?? undefined,
      image: row.image ?? undefined,
      choices: row.choices ?? undefined,
      correct: row.correct ?? undefined,
      correctValue: row.correct_value ?? undefined,
      explanation: row.explanation ?? undefined,
      layout: row.layout ?? undefined,
      moduleNumber: row.module_number ?? undefined,
      moduleLevel: row.module_level ?? undefined,
    }))
    return NextResponse.json({ questions })
  }

  // No filters: a lightweight recent-activity listing (used by the search-by-ID tool).
  const { data } = await supabase
    .from('questions')
    .select('id, kind, domain, difficulty, prompt, test_label, module_number, created_at')
    .order('created_at', { ascending: false })
    .limit(500)

  return NextResponse.json({ questions: data ?? [] })
}
