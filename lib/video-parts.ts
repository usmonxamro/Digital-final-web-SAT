/** A mock's walkthrough can be split across several YouTube videos (e.g. one per module). */
export type VideoPart = { id: string; title: string }

const YT_ID = /^[A-Za-z0-9_-]{11}$/

/** Parts of a mock's analysis from its test_configs row (falls back to the single legacy video_id). */
export function videoPartsOf(cfg: Record<string, unknown> | null | undefined): VideoPart[] {
  if (!cfg) return []
  const raw = cfg.video_parts
  if (Array.isArray(raw)) {
    const parts = raw
      .map((p) => ({ id: String((p as VideoPart)?.id ?? ''), title: String((p as VideoPart)?.title ?? '') }))
      .filter((p) => YT_ID.test(p.id))
    if (parts.length) return parts
  }
  const id = typeof cfg.video_id === 'string' ? cfg.video_id : ''
  return YT_ID.test(id) ? [{ id, title: '' }] : []
}

/** What a student sees on a part's tab: its title, or «1-qism». */
export function partTitle(p: VideoPart, i: number, total: number): string {
  if (p.title.trim()) return p.title.trim()
  return total > 1 ? `${i + 1}-qism` : 'Video tahlil'
}
