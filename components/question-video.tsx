'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Copy, Lock, PlayCircle, X } from 'lucide-react'
import { ProtectedVideoPlayer } from '@/components/protected-video-player'
import { unmaskId } from '@/lib/youtube'

export type VideoRelation = 'self' | 'same' | 'twin'

export type QuestionVideos = {
  available: Record<string, VideoRelation>
  unlimited: boolean
  limit: number | null
  usedToday: number
}

/** Which questions of a finished mock have a video explanation. One request, made only when `enabled`. */
export function useQuestionVideos(test: string, ids: string[], enabled = true): QuestionVideos | null {
  const [state, setState] = useState<QuestionVideos | null>(null)
  const key = ids.join(',')
  useEffect(() => {
    if (!enabled || !test || !key) return
    let cancelled = false
    fetch('/api/video/question', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ test, ids: key.split(',') }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d) return
        setState({
          available: d.available ?? {},
          unlimited: !!d.unlimited,
          limit: typeof d.limit === 'number' ? d.limit : null,
          usedToday: Number(d.usedToday ?? 0),
        })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [test, key, enabled])
  return state
}

/** "Video tahlil" button under a reviewed question; opens the explanation slice in a modal. */
export function QuestionVideoButton({
  test,
  questionId,
  relation,
  myLabel,
  watermark,
}: {
  test: string
  questionId: string
  relation: VideoRelation
  /** How this question is called in the student's own mock, e.g. «Math M1 · 10-savol». */
  myLabel: string
  watermark?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          setOpen(true)
        }}
        className="mt-3 flex w-full items-center gap-3 rounded-lg border border-[#fed7aa] bg-[linear-gradient(120deg,#fff7ed,#ffedd5)] px-3 py-2.5 text-left transition-shadow hover:shadow-md"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#FF6600] text-white">
          <PlayCircle className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-extrabold text-[#7c2d12]">Shu savolning video tahlili</span>
          <span className="block text-[12px] text-[#9a3412]">
            {relation === 'twin' ? 'Egizak savol tahlili — yechish usuli bir xil, sonlari boshqa' : 'Videoning aynan shu savolga tegishli qismi'}
          </span>
        </span>
      </button>
      {open && <QuestionVideoModal test={test} questionId={questionId} myLabel={myLabel} watermark={watermark} onClose={() => setOpen(false)} />}
    </>
  )
}

type Loaded = {
  id: string
  start: number
  end: number
  relation: VideoRelation
  source: { test: string; label: string | null }
  remaining: number | null
}

function QuestionVideoModal({
  test,
  questionId,
  myLabel,
  watermark,
  onClose,
}: {
  test: string
  questionId: string
  myLabel: string
  watermark?: string
  onClose: () => void
}) {
  const [state, setState] = useState<
    { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'locked'; message: string } | { kind: 'ready'; v: Loaded }
  >({ kind: 'loading' })

  useEffect(() => {
    let cancelled = false
    fetch(`/api/video/question?test=${encodeURIComponent(test)}&q=${encodeURIComponent(questionId)}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (cancelled) return
        if (r.status === 402 || d.locked) setState({ kind: 'locked', message: d.error ?? 'Bugungi bepul limit tugadi.' })
        else if (!r.ok || !d.m) setState({ kind: 'error', message: d.error ?? "Videoni yuklab bo'lmadi." })
        else
          setState({
            kind: 'ready',
            v: {
              id: unmaskId(d.m),
              start: Number(d.start ?? 0),
              end: Number(d.end ?? 0),
              relation: d.relation,
              source: d.source ?? { test: '', label: null },
              remaining: typeof d.remaining === 'number' ? d.remaining : null,
            },
          })
      })
      .catch(() => !cancelled && setState({ kind: 'error', message: "Server bilan bog'lanib bo'lmadi." }))
    return () => {
      cancelled = true
    }
  }, [test, questionId])

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-3 sm:p-6"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-3xl overflow-hidden rounded-2xl bg-white shadow-2xl" role="dialog" aria-modal="true">
        <div className="flex items-center gap-2 border-b border-[#e2e8f0] px-4 py-3">
          <PlayCircle className="size-5 text-[#FF6600]" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-extrabold text-[#0f172a]">{myLabel} — video tahlil</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Yopish" className="rounded-md p-1.5 text-[#64748b] hover:bg-[#f1f5f9]">
            <X className="size-5" />
          </button>
        </div>

        <div className="p-3 sm:p-4">
          {state.kind === 'loading' && (
            <div className="flex aspect-video items-center justify-center rounded-xl bg-black/85">
              <span className="size-10 animate-spin rounded-full border-[3px] border-white/70 border-t-transparent" />
            </div>
          )}

          {state.kind === 'error' && (
            <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-6 text-center text-sm font-semibold text-[#475569]">{state.message}</div>
          )}

          {state.kind === 'locked' && (
            <div className="rounded-xl border border-[#fed7aa] bg-[#fff7ed] p-6 text-center">
              <span className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-[#FF6600] text-white">
                <Lock className="size-6" />
              </span>
              <p className="text-[15px] font-bold text-[#7c2d12]">{state.message}</p>
              <p className="mt-1 text-[13px] text-[#9a3412]">Limit ertaga yangilanadi.</p>
              <a
                href="/dashboard?plans=1"
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#FF6600] px-5 py-2.5 text-[14px] font-extrabold text-white shadow-[0_8px_22px_rgba(255,102,0,.35)]"
              >
                PRO tariflarini ko&apos;rish
              </a>
            </div>
          )}

          {state.kind === 'ready' && (
            <>
              <RelationNotice v={state.v} myLabel={myLabel} currentTest={test} />
              <ProtectedVideoPlayer
                key={`${state.v.id}-${state.v.start}`}
                videoId={state.v.id}
                title={state.v.source.label ? `${state.v.source.label}` : myLabel}
                subtitle={state.v.relation === 'twin' ? 'Egizak savol tahlili' : 'Savol tahlili'}
                start={state.v.start}
                end={state.v.end}
                watermark={watermark}
              />
              {state.v.remaining !== null && (
                <p className="mt-2 text-center text-[12px] text-[#64748b]">
                  Bepul tarif: bugun yana {state.v.remaining} ta savol tahlilini ochishingiz mumkin.{' '}
                  <a href="/dashboard?plans=1" className="font-semibold text-[#FF6600] underline">
                    PRO — cheksiz
                  </a>
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** Explains why the video shows another number / other numbers than the student's own question. */
function RelationNotice({ v, myLabel, currentTest }: { v: Loaded; myLabel: string; currentTest: string }) {
  if (v.relation === 'self') return null
  const where = v.source.test && v.source.test !== currentTest ? `«${v.source.test}» mockida` : 'videoda'
  const asLabel = v.source.label ? `«${v.source.label}»` : 'boshqa raqam bilan'

  if (v.relation === 'same') {
    return (
      <div className="mb-3 flex gap-3 rounded-xl border border-[#bfdbfe] bg-[#eff6ff] p-3 text-[13px] leading-snug text-[#1e3a8a]">
        <Copy className="mt-0.5 size-4 shrink-0" />
        <p>
          <b>Bu aynan sizning savolingiz.</b> U {where} ham bo&apos;lgan, shuning uchun videoda {asLabel} deb aytiladi. Sizda esa
          bu — <b>{myLabel}</b>.
        </p>
      </div>
    )
  }
  return (
    <div className="mb-3 flex gap-3 rounded-xl border border-[#fcd34d] bg-[#fffbeb] p-3 text-[13px] leading-snug text-[#78350f]">
      <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-[#f59e0b] text-[11px] font-black text-white">
        2×
      </span>
      <p>
        <b>Bu sizning savolingizning egizagi.</b> Tuzilishi va yechish usuli bir xil, faqat sonlari boshqacha. Videoda u {where}{' '}
        {asLabel} deb aytiladi. Usulni ko&apos;rib bo&apos;lgach, o&apos;zingizning <b>{myLabel}</b> savolingizni shu yo&apos;l bilan
        qayta ishlab ko&apos;ring.
      </p>
    </div>
  )
}
