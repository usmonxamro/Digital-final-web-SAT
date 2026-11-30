import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { requireAdmin } from '@/lib/admin-auth'
import { adminErrorResponse } from '@/lib/admin-errors'
import { isMissingColumn, MIGRATION_HINT } from '@/lib/db-columns'
import { parseYouTubeId } from '@/lib/youtube'
import { videoPartsOf, type VideoPart } from '@/lib/video-parts'

/**
 * Attach a mock's YouTube video analysis — one video or several parts (one per module, say).
 * Body: { testLabel, parts: [{ url, title }] }  (legacy: { testLabel, url }; empty list / "" removes).
 */
export async function POST(req: NextRequest) {
  try {
    await requireAdmin()
  } catch (e) {
    return adminErrorResponse(e)
  }
  const body = await req.json().catch(() => null)
  const testLabel = typeof body?.testLabel === 'string' ? body.testLabel.trim() : ''
  if (!testLabel) return NextResponse.json({ error: 'Mock nomi kerak.' }, { status: 400 })

  const input: { url?: unknown; title?: unknown }[] = Array.isArray(body?.parts)
    ? body.parts
    : typeof body?.url === 'string' && body.url.trim()
      ? [{ url: body.url, title: '' }]
      : []

  const parts: VideoPart[] = []
  for (const [i, p] of input.slice(0, 10).entries()) {
    const url = typeof p?.url === 'string' ? p.url.trim() : ''
    if (!url) continue
    const id = parseYouTubeId(url)
    if (!id) return NextResponse.json({ error: `${i + 1}-qism: YouTube havolasi noto'g'ri.` }, { status: 400 })
    parts.push({ id, title: typeof p?.title === 'string' ? p.title.trim().slice(0, 60) : '' })
  }

  const row = { video_id: parts[0]?.id ?? null, video_parts: parts.length ? parts : null }
  const supabase = supabaseAdmin()
  const { data: existing } = await supabase.from('test_configs').select('test_label').eq('test_label', testLabel).maybeSingle()
  let { error } = existing
    ? await supabase.from('test_configs').update(row).eq('test_label', testLabel)
    : await supabase.from('test_configs').insert({ test_label: testLabel, ...row })
  if (error && isMissingColumn(error, 'video_parts')) {
    // v123 not applied yet — keep working with the single legacy video.
    ;({ error } = existing
      ? await supabase.from('test_configs').update({ video_id: row.video_id }).eq('test_label', testLabel)
      : await supabase.from('test_configs').insert({ test_label: testLabel, video_id: row.video_id }))
  }
  if (error) {
    return NextResponse.json({ error: isMissingColumn(error, 'video_id') ? MIGRATION_HINT : error.message }, { status: 500 })
  }
  return NextResponse.json({ ok: true, videoId: row.video_id, parts })
}

/** Current video parts for the admin form. */
export async function GET(req: NextRequest) {
  try {
    await requireAdmin()
  } catch (e) {
    return adminErrorResponse(e)
  }
  const testLabel = req.nextUrl.searchParams.get('testLabel') ?? ''
  const { data } = await supabaseAdmin().from('test_configs').select('*').eq('test_label', testLabel).maybeSingle()
  const parts = videoPartsOf(data)
  return NextResponse.json({ videoId: parts[0]?.id ?? null, parts })
}
