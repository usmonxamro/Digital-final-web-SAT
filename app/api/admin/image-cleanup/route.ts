import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { requireAdmin } from '@/lib/admin-auth'
import { adminErrorResponse } from '@/lib/admin-errors'

/**
 * Leftover copies in «question-images»: not used anywhere, while a byte-identical file is in use.
 * Deleting them loses nothing. Unique unused pictures are kept as a backup on purpose.
 */
async function duplicates() {
  const { data, error } = await supabaseAdmin().rpc('duplicate_orphan_images')
  if (error) throw new Error(error.message)
  return (data ?? []) as { name: string; size: number }[]
}

export async function GET() {
  try {
    await requireAdmin()
  } catch (e) {
    return adminErrorResponse(e)
  }
  try {
    const list = await duplicates()
    return NextResponse.json({ count: list.length, bytes: list.reduce((s, x) => s + Number(x.size || 0), 0) })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Xatolik.' }, { status: 500 })
  }
}

export async function POST() {
  try {
    await requireAdmin()
  } catch (e) {
    return adminErrorResponse(e)
  }
  try {
    const list = await duplicates()
    let removed = 0
    for (let i = 0; i < list.length; i += 100) {
      const names = list.slice(i, i + 100).map((x) => x.name)
      const { data, error } = await supabaseAdmin().storage.from('question-images').remove(names)
      if (error) throw new Error(error.message)
      removed += data?.length ?? 0
    }
    return NextResponse.json({ ok: true, removed })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Xatolik.' }, { status: 500 })
  }
}
