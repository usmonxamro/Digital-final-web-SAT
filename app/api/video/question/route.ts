import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { verifySession, SESSION_COOKIE } from '@/lib/auth'
import { supabaseAdmin } from '@/lib/supabase'
import { adminIdentity } from '@/lib/admin-auth'
import { planOf } from '@/lib/plan-db'
import { maskId } from '@/lib/youtube'
import { FREE_VIDEOS_PER_DAY, resolveQuestionVideos, tashkentToday } from '@/lib/question-video'

type Supa = ReturnType<typeof supabaseAdmin>

async function finishedMock(supabase: Supa, userId: string, test: string): Promise<boolean> {
  const [{ data: att }, { data: st }] = await Promise.all([
    supabase.from('test_attempts').select('id').eq('user_id', userId).eq('test_label', test).limit(1),
    supabase.from('mock_starts').select('id').eq('user_id', userId).eq('test_label', test).not('graded_at', 'is', null).limit(1),
  ])
  return (att ?? []).length > 0 || (st ?? []).length > 0
}

/** Who is asking, and how many explanation slices they may still open today (null = unlimited). */
async function viewer(supabase: Supa) {
  const cookieStore = await cookies()
  const session = verifySession(cookieStore.get(SESSION_COOKIE)?.value)
  const isAdmin = !!(await adminIdentity().catch(() => null))
  if (!session && !isAdmin) return null
  let unlimited = isAdmin
  if (!unlimited && session) unlimited = (await planOf(supabase, session.userId)) !== 'free'
  let seenToday: string[] = []
  if (!unlimited && session) {
    const { data } = await supabase
      .from('question_video_views')
      .select('segment_id')
      .eq('user_id', session.userId)
      .eq('viewed_on', tashkentToday())
    seenToday = (data ?? []).map((r) => r.segment_id as string)
  }
  return { session, isAdmin, unlimited, seenToday }
}

/**
 * POST { test, ids } → which of these questions have a video explanation (no video ids here),
 * plus the viewer's daily allowance.
 */
export async function POST(req: NextRequest) {
  const supabase = supabaseAdmin()
  const v = await viewer(supabase)
  if (!v) return NextResponse.json({ error: 'Kirish talab qilinadi.' }, { status: 401 })
  const body = await req.json().catch(() => null)
  const test = typeof body?.test === 'string' ? body.test.slice(0, 120) : ''
  const ids: string[] = Array.isArray(body?.ids) ? body.ids.filter((x: unknown) => typeof x === 'string').slice(0, 200) : []
  if (!test || ids.length === 0) return NextResponse.json({ available: {} })

  try {
    const map = await resolveQuestionVideos(supabase, ids)
    const available: Record<string, 'self' | 'same' | 'twin'> = {}
    for (const [id, r] of map) available[id] = r.relation
    return NextResponse.json({
      available,
      unlimited: v.unlimited,
      limit: v.unlimited ? null : FREE_VIDEOS_PER_DAY,
      usedToday: v.seenToday.length,
    })
  } catch {
    // v122 not applied yet, or a transient error — simply no buttons.
    return NextResponse.json({ available: {} })
  }
}

/** GET ?test=&q= → the slice to play for this question (counts toward the free daily limit). */
export async function GET(req: NextRequest) {
  const supabase = supabaseAdmin()
  const v = await viewer(supabase)
  if (!v) return NextResponse.json({ error: 'Kirish talab qilinadi.' }, { status: 401 })
  const test = req.nextUrl.searchParams.get('test')?.slice(0, 120) ?? ''
  const qid = req.nextUrl.searchParams.get('q') ?? ''
  if (!test || !qid) return NextResponse.json({ error: 'Savol topilmadi.' }, { status: 400 })

  const { data: qrow } = await supabase.from('questions').select('id, test_label').eq('id', qid).maybeSingle()
  if (!qrow || qrow.test_label !== test) return NextResponse.json({ error: 'Savol topilmadi.' }, { status: 404 })

  if (!v.isAdmin && v.session && !(await finishedMock(supabase, v.session.userId, test))) {
    return NextResponse.json({ error: "Tahlil mockni yechib bo'lgandan keyin ochiladi." }, { status: 403 })
  }

  const found = (await resolveQuestionVideos(supabase, [qid])).get(qid)
  if (!found) return NextResponse.json({ error: "Bu savol uchun video tahlil hali qo'shilmagan." }, { status: 404 })
  const seg = found.segment

  if (!v.unlimited && v.session) {
    const already = v.seenToday.includes(seg.id)
    if (!already && v.seenToday.length >= FREE_VIDEOS_PER_DAY) {
      return NextResponse.json(
        {
          locked: true,
          limit: FREE_VIDEOS_PER_DAY,
          error: `Bepul tarifda kuniga ${FREE_VIDEOS_PER_DAY} ta savol tahlili ochiladi. Cheksiz ko'rish uchun PRO ga o'ting.`,
        },
        { status: 402 },
      )
    }
    if (!already) {
      await supabase
        .from('question_video_views')
        .upsert(
          { user_id: v.session.userId, segment_id: seg.id, question_id: qid, viewed_on: tashkentToday() },
          { onConflict: 'user_id,segment_id,viewed_on', ignoreDuplicates: true },
        )
    }
  }

  const used = v.unlimited ? null : v.seenToday.includes(seg.id) ? v.seenToday.length : v.seenToday.length + 1
  return NextResponse.json({
    m: maskId(seg.video_id),
    start: seg.start_sec,
    end: seg.end_sec,
    relation: found.relation,
    source: { test: seg.test_label, label: seg.q_label },
    remaining: used === null ? null : Math.max(0, FREE_VIDEOS_PER_DAY - used),
  })
}
