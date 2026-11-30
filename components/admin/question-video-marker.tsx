'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Copy, GripVertical, Loader2, Pause, Play, Scissors, Timer, X } from 'lucide-react'
import { loadYouTubeApi, type YTPlayer } from '@/components/protected-video-player'
import { parseYouTubeId } from '@/lib/youtube'

type QItem = {
  id: string
  label: string
  kind: string
  preview: string
  hasImage: boolean
  own: { videoId: string; start: number; end: number } | null
  inherited: { relation: 'same' | 'twin'; test: string; label: string | null } | null
}

type Edit = { start: number | null; end: number | null; video: string | null }

const fmt = (t: number | null) => {
  if (t === null || !Number.isFinite(t)) return ''
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  const s = Math.floor(t % 60)
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}
/** «1:02:05», «12:30», «95» → seconds; empty → null; garbage → NaN. */
function parseTime(s: string): number | null {
  const v = s.trim()
  if (!v) return null
  const parts = v.split(':').map((x) => Number(x))
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return NaN
  return parts.reduce((acc, n) => acc * 60 + n, 0)
}

/** Button + full-screen tool: mark where each question starts and ends in the mock's long video. */
export function QuestionVideoMarkerButton({ testLabel }: { testLabel: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-2 flex items-center gap-1.5 rounded-lg border border-orange-300 bg-orange-50 px-3 py-2 text-[12.5px] font-bold text-orange-800 hover:bg-orange-100"
      >
        <Scissors size={14} /> Savollar bo&apos;yicha belgilash (har bir savol tahlili)
      </button>
      {open && <Marker testLabel={testLabel} onClose={() => setOpen(false)} />}
    </>
  )
}

function Marker({ testLabel, onClose }: { testLabel: string; onClose: () => void }) {
  const [items, setItems] = useState<QItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [url, setUrl] = useState('')
  const [parts, setParts] = useState<{ id: string; title: string }[]>([])
  const pendingSeek = useRef<number | null>(null)
  const rateRef = useRef(1)
  const [edits, setEdits] = useState<Record<string, Edit>>({})
  const [drafts, setDrafts] = useState<Record<string, { start: string; end: string }>>({})
  const [active, setActive] = useState(0)
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    setError(null)
    const r = await fetch(`/api/admin/question-videos?test=${encodeURIComponent(testLabel)}`).catch(() => null)
    const d = r ? await r.json().catch(() => ({})) : {}
    if (!r?.ok) {
      setError(d.error ?? 'Yuklab bo‘lmadi.')
      return
    }
    const qs: QItem[] = d.questions ?? []
    setItems(qs)
    const ps: { id: string; title: string }[] = d.parts ?? []
    setParts(ps)
    const firstOwn = qs.find((q) => q.own)?.own?.videoId
    const first = ps[0]?.id ?? firstOwn ?? d.mockVideoId
    setUrl((u) => u || (first ? `https://youtu.be/${first}` : ''))
    setEdits({})
    setDrafts({})
  }, [testLabel])

  useEffect(() => {
    load()
  }, [load])

  const videoId = parseYouTubeId(url)

  /* --------------------------------- player -------------------------------- */
  const mountRef = useRef<HTMLDivElement>(null)
  const playerRef = useRef<YTPlayer | null>(null)
  const [now, setNow] = useState(0)
  useEffect(() => {
    if (!videoId) return
    let cancelled = false
    loadYouTubeApi().then(() => {
      if (cancelled || !mountRef.current || !window.YT) return
      const target = document.createElement('div')
      mountRef.current.replaceChildren(target)
      playerRef.current = new window.YT.Player(target, {
        videoId,
        width: '100%',
        height: '100%',
        playerVars: { controls: 1, rel: 0, modestbranding: 1, playsinline: 1, origin: window.location.origin },
        events: {
          onReady: () => {
            playerRef.current?.setPlaybackRate(rateRef.current)
            // «▶» on a question that lives in another part: switch video, then jump.
            if (pendingSeek.current !== null) {
              playerRef.current?.seekTo(pendingSeek.current, true)
              playerRef.current?.playVideo()
              pendingSeek.current = null
            }
          },
        },
      })
    })
    const t = setInterval(() => {
      const p = playerRef.current
      if (p && typeof p.getCurrentTime === 'function') setNow(p.getCurrentTime() || 0)
    }, 300)
    return () => {
      cancelled = true
      clearInterval(t)
      playerRef.current?.destroy()
      playerRef.current = null
      mountRef.current?.replaceChildren()
    }
  }, [videoId])

  /* --------------------------------- values -------------------------------- */
  const valueOf = useCallback(
    (q: QItem): Edit => edits[q.id] ?? { start: q.own?.start ?? null, end: q.own?.end ?? null, video: q.own?.videoId ?? null },
    [edits],
  )
  const dirtyIds = Object.keys(edits)

  function setValue(q: QItem, patch: Partial<Edit>) {
    const next = { ...valueOf(q), ...patch }
    if ((patch.start !== undefined && patch.start !== null) || (patch.end !== undefined && patch.end !== null)) next.video = videoId
    setEdits((e) => ({ ...e, [q.id]: next }))
    setDrafts((d) => {
      const c = { ...d }
      delete c[q.id]
      return c
    })
  }

  const visible = useMemo(() => {
    const all = (items ?? []).map((q, i) => ({ q, i }))
    return onlyMissing ? all.filter(({ q }) => !q.own && !q.inherited && !edits[q.id]?.start) : all
  }, [items, onlyMissing, edits])

  function markStart(i = active) {
    const q = items?.[i]
    if (!q) return
    setValue(q, { start: Math.floor(now) })
  }
  function markEnd(i = active) {
    const q = items?.[i]
    if (!q) return
    setValue(q, { end: Math.ceil(now) })
    // next question becomes active — the usual flow is start, end, start, end…
    if (items && i + 1 < items.length) setActive(i + 1)
  }
  function playFrom(q: QItem) {
    const v = valueOf(q)
    if (v.start === null) return
    if (v.video && v.video !== videoId) {
      pendingSeek.current = v.start
      setUrl(`https://youtu.be/${v.video}`)
      return
    }
    if (!playerRef.current) return
    playerRef.current.seekTo(v.start, true)
    playerRef.current.playVideo()
  }

  /* ------------------------------- transport ------------------------------- */
  const [playing, setPlaying] = useState(false)
  const [rate, setRate] = useState(1)
  useEffect(() => {
    const t = setInterval(() => {
      const p = playerRef.current
      if (p && typeof p.getPlayerState === 'function') setPlaying(p.getPlayerState() === 1)
    }, 300)
    return () => clearInterval(t)
  }, [])
  function seekBy(d: number) {
    const p = playerRef.current
    if (!p || typeof p.getCurrentTime !== 'function') return
    const dur = p.getDuration() || Infinity
    const t = Math.min(Math.max(0, p.getCurrentTime() + d), dur)
    p.seekTo(t, true)
    setNow(t)
  }
  function togglePlay() {
    const p = playerRef.current
    if (!p || typeof p.getPlayerState !== 'function') return
    if (p.getPlayerState() === 1) p.pauseVideo()
    else p.playVideo()
  }
  function changeRate(r: number) {
    setRate(r)
    rateRef.current = r
    playerRef.current?.setPlaybackRate(r)
  }

  /* ---------------------- resizable video | list split --------------------- */
  const [leftPct, setLeftPct] = useState(() => {
    try {
      const v = Number(localStorage.getItem('qv-marker-left'))
      return v >= 30 && v <= 82 ? v : 58
    } catch {
      return 58
    }
  })
  const [dragging, setDragging] = useState(false)
  const splitRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!dragging) return
    const onMove = (e: PointerEvent) => {
      const box = splitRef.current?.getBoundingClientRect()
      if (!box) return
      const pct = ((e.clientX - box.left) / box.width) * 100
      setLeftPct(Math.min(82, Math.max(30, pct)))
    }
    const onUp = () => setDragging(false)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [dragging])
  useEffect(() => {
    if (dragging) return
    try {
      localStorage.setItem('qv-marker-left', String(Math.round(leftPct)))
    } catch {}
  }, [leftPct, dragging])

  // Keyboard (not while typing in a field): S = start, E = end, Space = play/pause,
  // ← → = 5 s, Shift + ← → = 10 s.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.key === 'Escape') onClose()
      else if (e.key === 's' || e.key === 'S') markStart()
      else if (e.key === 'e' || e.key === 'E') markEnd()
      else if (e.key === ' ') {
        e.preventDefault()
        togglePlay()
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        seekBy(e.shiftKey ? -10 : -5)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        seekBy(e.shiftKey ? 10 : 5)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])

  async function save() {
    if (!items) return
    setMsg(null)
    const payload = []
    for (const id of dirtyIds) {
      const q = items.find((x) => x.id === id)
      if (!q) continue
      const v = edits[id]
      if (v.start === null && v.end === null) payload.push({ questionId: id, label: q.label, start: null, end: null, video: null })
      else if (v.start === null || v.end === null) {
        setMsg({ ok: false, text: `${q.label}: boshi va oxiri ikkalasi ham kerak.` })
        return
      } else payload.push({ questionId: id, label: q.label, start: v.start, end: v.end, video: v.video ?? videoId })
    }
    if (payload.length === 0) return
    setBusy(true)
    const r = await fetch('/api/admin/question-videos', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ test: testLabel, video: url, items: payload }),
    }).catch(() => null)
    const d = r ? await r.json().catch(() => ({})) : {}
    setBusy(false)
    if (!r?.ok) {
      setMsg({ ok: false, text: d.error ?? 'Saqlab bo‘lmadi.' })
      return
    }
    setMsg({ ok: true, text: `Saqlandi: ${d.saved} ta${d.removed ? `, o‘chirildi: ${d.removed} ta` : ''}.` })
    await load()
  }

  const total = items?.length ?? 0
  const ownCount = items?.filter((q) => q.own).length ?? 0
  const inhCount = items?.filter((q) => !q.own && q.inherited).length ?? 0

  return createPortal(
    <div className="fixed inset-0 z-[90] flex flex-col bg-[#f8fafc]">
      {/* header */}
      <div className="flex flex-wrap items-center gap-3 border-b border-line bg-white px-4 py-3">
        <Scissors size={18} className="text-orange-600" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-extrabold text-ink">{testLabel} — savollar bo&apos;yicha video tahlil</div>
          <div className="text-[12px] text-ink-faint">
            O&apos;zida: {ownCount} · egizagidan: {inhCount} · tahlilsiz: {total - ownCount - inhCount} / {total}
          </div>
        </div>
        <button
          type="button"
          onClick={save}
          disabled={busy || dirtyIds.length === 0}
          className="flex items-center gap-1.5 rounded-lg bg-ink px-4 py-2 text-[13px] font-bold text-white disabled:opacity-40"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Saqlash{dirtyIds.length ? ` (${dirtyIds.length})` : ''}
        </button>
        <button type="button" onClick={onClose} aria-label="Yopish" className="rounded-md p-2 text-ink-soft hover:bg-slate-100">
          <X size={18} />
        </button>
      </div>

      <div
        ref={splitRef}
        className="relative flex min-h-0 flex-1 flex-col lg:flex-row"
        style={{ ['--left' as string]: `${leftPct}%` }}
      >
        {/* while dragging, the YouTube iframe must not swallow the mouse */}
        {dragging && <div className="fixed inset-0 z-[95] cursor-col-resize" />}
        {/* video side */}
        <div className="shrink-0 overflow-y-auto border-b border-line p-4 lg:w-[var(--left)] lg:border-b-0">
          {parts.length > 1 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {parts.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setUrl(`https://youtu.be/${p.id}`)}
                  className={`rounded-lg px-3 py-1.5 text-[12.5px] font-bold ${
                    p.id === videoId ? 'bg-orange-600 text-white' : 'border border-line bg-white text-ink-soft hover:bg-slate-50'
                  }`}
                >
                  {p.title}
                </button>
              ))}
            </div>
          )}
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Tahlil videosi: https://youtu.be/..."
            className="mb-3 w-full rounded-lg border border-line bg-white px-3 py-2 text-[13px] focus:border-green focus:outline-none"
          />
          <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
            {videoId ? (
              <div ref={mountRef} className="h-full w-full [&>iframe]:h-full [&>iframe]:w-full" />
            ) : (
              <div className="flex h-full items-center justify-center text-[13px] text-white/70">YouTube havolasini kiriting</div>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {[-10, -5].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => seekBy(d)}
                title={d === -10 ? 'Shift + ←' : '←'}
                className="rounded-lg border border-line bg-white px-2.5 py-1.5 text-[12.5px] font-bold text-ink hover:bg-slate-100"
              >
                ⟲ {Math.abs(d)}s
              </button>
            ))}
            <button
              type="button"
              onClick={togglePlay}
              title="Probel"
              className="flex items-center justify-center rounded-lg bg-ink px-3 py-1.5 text-white"
              aria-label={playing ? 'Pauza' : "O'ynatish"}
            >
              {playing ? <Pause size={15} /> : <Play size={15} />}
            </button>
            {[5, 10].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => seekBy(d)}
                title={d === 10 ? 'Shift + →' : '→'}
                className="rounded-lg border border-line bg-white px-2.5 py-1.5 text-[12.5px] font-bold text-ink hover:bg-slate-100"
              >
                {d}s ⟳
              </button>
            ))}
            <select
              value={rate}
              onChange={(e) => changeRate(Number(e.target.value))}
              title="Tezlik"
              className="rounded-lg border border-line bg-white px-2 py-1.5 text-[12.5px] font-bold text-ink"
            >
              {[0.75, 1, 1.25, 1.5, 1.75, 2].map((r) => (
                <option key={r} value={r}>
                  {r}×
                </option>
              ))}
            </select>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-ink px-2.5 py-1.5 font-mono text-[14px] font-bold text-white tabular-nums">{fmt(now)}</span>
            <button
              type="button"
              onClick={() => markStart()}
              className="flex items-center gap-1.5 rounded-lg bg-green-600 px-3 py-2 text-[13px] font-bold text-white"
            >
              <Timer size={14} /> Boshi (S)
            </button>
            <button
              type="button"
              onClick={() => markEnd()}
              className="flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-[13px] font-bold text-white"
            >
              <Timer size={14} /> Oxiri (E)
            </button>
            <span className="text-[12px] text-ink-soft">
              Faol: <b>{items?.[active]?.label ?? '—'}</b>
            </span>
          </div>
          <p className="mt-3 text-[12px] leading-relaxed text-ink-faint">
            Videoni qo&apos;ying, savol tahlili boshlanganda <b>S</b>, tugaganda <b>E</b> ni bosing — keyingi savol o&apos;zi faol bo&apos;ladi.
            <b> ← →</b> — 5 soniya, <b>Shift + ← →</b> — 10 soniya, <b>Probel</b> — pauza. O&apos;rtadagi chiziqni sichqoncha bilan
            surib, video oynasini kattalashtiring.
            Savollar orasidagi ortiqcha gaplar hech qaysi bo&apos;lakka kirmaydi. «Egizagidan» belgisi bor savollarga o&apos;quvchi boshqa
            mockdagi tahlilni avtomatik ko&apos;radi — ularni qayta belgilash shart emas.
          </p>
          {msg && <div className={`mt-2 text-[12.5px] font-semibold ${msg.ok ? 'text-green-deep' : 'text-red-600'}`}>{msg.text}</div>}
          {error && <div className="mt-2 text-[12.5px] font-semibold text-red-600">{error}</div>}
        </div>

        {/* drag handle (desktop) — double-click resets */}
        <div
          role="separator"
          aria-orientation="vertical"
          title="Surib o'lchamni o'zgartiring (ikki marta bosish — asl holat)"
          onPointerDown={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDoubleClick={() => setLeftPct(58)}
          className={`group hidden w-2 shrink-0 cursor-col-resize items-center justify-center border-x border-line lg:flex ${
            dragging ? 'bg-orange-200' : 'bg-slate-100 hover:bg-orange-100'
          }`}
        >
          <GripVertical size={14} className="text-ink-faint group-hover:text-orange-600" />
        </div>

        {/* questions side */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <label className="flex items-center gap-2 border-b border-line bg-white px-4 py-2 text-[12.5px] font-semibold text-ink-soft">
            <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} />
            Faqat tahlili yo&apos;q savollar
          </label>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {!items && !error && (
              <div className="p-6">
                <Loader2 className="animate-spin text-ink-faint" />
              </div>
            )}
            {visible.map(({ q, i }) => {
              const v = valueOf(q)
              const d = drafts[q.id]
              const dirty = !!edits[q.id]
              return (
                <div
                  key={q.id}
                  onClick={() => setActive(i)}
                  className={`cursor-pointer border-b border-line px-4 py-2.5 ${i === active ? 'bg-orange-50 ring-2 ring-inset ring-orange-300' : 'bg-white hover:bg-slate-50'}`}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-[12.5px] font-extrabold text-ink">{q.label}</span>
                    {q.own && !dirty && <span className="rounded bg-green-100 px-1.5 py-0.5 text-[10.5px] font-bold text-green-800">O&apos;zida bor</span>}
                    {!q.own && q.inherited && (
                      <span
                        title={`${q.inherited.test} · ${q.inherited.label ?? ''}`}
                        className="flex items-center gap-1 rounded bg-blue-100 px-1.5 py-0.5 text-[10.5px] font-bold text-blue-800"
                      >
                        <Copy size={10} />
                        {q.inherited.relation === 'same' ? 'Aynan shu savol' : 'Egizagidan'}: {q.inherited.test}
                      </span>
                    )}
                    {dirty && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10.5px] font-bold text-amber-800">o&apos;zgardi</span>}
                    {parts.length > 1 && v.video && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-bold text-ink-soft">
                        {parts.find((p) => p.id === v.video)?.title ?? 'boshqa video'}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[12px] text-ink-faint">
                    {q.hasImage ? '🖼 ' : ''}
                    {q.preview}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                    {(['start', 'end'] as const).map((k) => (
                      <input
                        key={k}
                        value={d ? d[k] : fmt(v[k])}
                        placeholder={k === 'start' ? 'boshi' : 'oxiri'}
                        onFocus={() => setActive(i)}
                        onChange={(e) =>
                          setDrafts((x) => ({ ...x, [q.id]: { ...(x[q.id] ?? { start: fmt(v.start), end: fmt(v.end) }), [k]: e.target.value } }))
                        }
                        onBlur={(e) => {
                          const t = parseTime(e.target.value)
                          if (t === null || Number.isFinite(t)) setValue(q, { [k]: t } as Partial<Edit>)
                        }}
                        className="w-[76px] rounded-md border border-line px-2 py-1 font-mono text-[12.5px] focus:border-green focus:outline-none"
                      />
                    ))}
                    <button
                      type="button"
                      title="Hozirgi vaqtni boshi qilish"
                      onClick={() => markStart(i)}
                      className="rounded-md border border-green-300 px-2 py-1 text-[11.5px] font-bold text-green-700 hover:bg-green-50"
                    >
                      ⏱ boshi
                    </button>
                    <button
                      type="button"
                      title="Hozirgi vaqtni oxiri qilish"
                      onClick={() => markEnd(i)}
                      className="rounded-md border border-red-300 px-2 py-1 text-[11.5px] font-bold text-red-700 hover:bg-red-50"
                    >
                      ⏱ oxiri
                    </button>
                    <button
                      type="button"
                      title="Boshidan qo'yib ko'rish"
                      onClick={() => playFrom(q)}
                      disabled={v.start === null}
                      className="rounded-md border border-line p-1 text-ink-soft hover:bg-slate-100 disabled:opacity-30"
                    >
                      <Play size={13} />
                    </button>
                    {(v.start !== null || v.end !== null) && (
                      <button
                        type="button"
                        title="Bo'lakni olib tashlash"
                        onClick={() => setValue(q, { start: null, end: null })}
                        className="rounded-md border border-line p-1 text-red-600 hover:bg-red-50"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
