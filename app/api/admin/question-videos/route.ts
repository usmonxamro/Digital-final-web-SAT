import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { requireAdmin } from '@/lib/admin-auth'
import { adminErrorResponse } from '@/lib/admin-errors'
import { parseYouTubeId } from '@/lib/youtube'
import { resolveQuestionVideos, type Resolved } from '@/lib/question-video'
import { videoPartsOf, partTitle } from '@/lib/video-parts'

const MIGRATION = "Avval Supabase'da supabase/v122_question_videos.sql ni ishga tushiring."

type Row = { id: string; kind: string; module_number: number | null; prompt: string | null; image: string | null }

/** Exam order + the label a student sees: «Math — Module 1 · 5-savol». */
function ordered(rows: Row[]) {
  const out: { row: Row; label: string }[] = []
  for (const kind of ['reading', 'math'] as const) {
    const list = rows.filter((r) => r.kind === kind)
    const name = kind === 'reading' ? 'Reading and Writing' : 'Math'
    const hasModules = list.some((r) => r.module_number === 1 || r.module_number === 2)
    const half = Math.ceil(list.length / 2)
    const mods: Row[][] = hasModules
      ? [
          list.filter((r) => r.module_number !== 2 && r.module_number !== 3),
          list.filter((r) => r.module_number === 2),
          list.filter((r) => r.module_number === 3), // adaptive: the easier Module 2
        ]
      : [list.slice(0, half), list.slice(half)]
    const modName = ['Module 1', 'Module 2', 'Module 2 (oson)']
    mods.forEach((m, mi) => m.forEach((row, i) => out.push({ row, label: `${name} — ${modName[mi]} · ${i + 1}-savol` })))
  }
  return out
}

export async function GET(req: NextRequest) {
  try {
    await requireAdmin()
  } catch (e) {
    return adminErrorResponse(e)
  }
  const test = req.nextUrl.searchParams.get('test') ?? ''
  if (!test) return NextResponse.json({ error: 'Mock nomi kerak.' }, { status: 400 })
  const supabase = supabaseAdmin()

  const [{ data: rows, error }, { data: cfg }] = await Promise.all([
    supabase
      .from('questions')
      .select('id, kind, module_number, prompt, image')
      .eq('test_label', test)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true }),
    supabase.from('test_configs').select('*').eq('test_label', test).maybeSingle(),
  ])
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const list = ordered((rows ?? []) as Row[])
  let resolved = new Map<string, Resolved>()
  try {
    resolved = await resolveQuestionVideos(supabase, list.map((x) => x.row.id))
  } catch {
    return NextResponse.json({ error: MIGRATION }, { status: 500 })
  }

  return NextResponse.json({
    mockVideoId: (cfg?.video_id as string) ?? null,
    parts: (() => {
      const ps = videoPartsOf(cfg)
      return ps.map((p, i) => ({ id: p.id, title: partTitle(p, i, ps.length) }))
    })(),
    questions: list.map(({ row, label }) => {
      const r = resolved.get(row.id)
      return {
        id: row.id,
        label,
        kind: row.kind,
        preview: (row.prompt ?? '').replace(/\s+/g, ' ').slice(0, 110),
        hasImage: !!row.image,
        own: r?.relation === 'self' ? { videoId: r.segment.video_id, start: r.segment.start_sec, end: r.segment.end_sec } : null,
        inherited:
          r && r.relation !== 'self'
            ? { relation: r.relation, test: r.segment.test_label, label: r.segment.q_label }
            : null,
      }
    }),
  })
}

/**
 * PUT { test, video, items: [{ questionId, label, start, end }] }
 * start/end in seconds; an item with start === null removes that question's slice.
 */
export async function PUT(req: NextRequest) {
  try {
    await requireAdmin()
  } catch (e) {
    return adminErrorResponse(e)
  }
  const body = await req.json().catch(() => null)
  const test = typeof body?.test === 'string' ? body.test.trim() : ''
  const videoId = typeof body?.video === 'string' ? parseYouTubeId(body.video) : null
  const items: { questionId: string; label?: string; start: number | null; end: number | null; video?: string }[] = Array.isArray(body?.items)
    ? body.items
    : []
  if (!test) return NextResponse.json({ error: 'Mock nomi kerak.' }, { status: 400 })

  const supabase = supabaseAdmin()
  const { data: own } = await supabase.from('questions').select('id').eq('test_label', test)
  const allowed = new Set((own ?? []).map((r) => r.id as string))

  const upserts: Record<string, unknown>[] = []
  const removes: string[] = []
  for (const it of items) {
    if (!allowed.has(it.questionId)) continue
    if (it.start === null || it.start === undefined) {
      removes.push(it.questionId)
      continue
    }
    const start = Math.max(0, Math.round(Number(it.start)))
    const end = Math.round(Number(it.end))
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      return NextResponse.json({ error: `${it.label ?? 'Savol'}: oxiri boshidan keyin bo'lishi kerak.` }, { status: 400 })
    }
    // each slice may live in its own video (the walkthrough split per module)
    const vid = (typeof it.video === 'string' && parseYouTubeId(it.video)) || videoId
    if (!vid) return NextResponse.json({ error: `${it.label ?? 'Savol'}: YouTube havolasi noto'g'ri yoki kiritilmagan.` }, { status: 400 })
    upserts.push({
      question_id: it.questionId,
      test_label: test,
      q_label: typeof it.label === 'string' ? it.label.slice(0, 80) : null,
      video_id: vid,
      start_sec: start,
      end_sec: end,
      updated_at: new Date().toISOString(),
    })
  }

  if (upserts.length) {
    const { error } = await supabase.from('question_videos').upsert(upserts, { onConflict: 'question_id' })
    if (error) return NextResponse.json({ error: error.message.includes('question_videos') ? MIGRATION : error.message }, { status: 500 })
  }
  if (removes.length) {
    const { error } = await supabase.from('question_videos').delete().in('question_id', removes)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json({ ok: true, saved: upserts.length, removed: removes.length })
}
