'use client'

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, BookOpen, Check, ListChecks, Loader2, RefreshCw, Search, X } from 'lucide-react'
import { bookBasket, useBookBasket, type BookPick } from '@/components/admin/book-basket'
import { ChoiceContent } from '@/components/choice-content'
import { QuestionStimulus } from '@/components/question-stimulus'
import type { Choice, Question } from '@/lib/test-data'
import type { BankRow } from '@/app/api/admin/question-bank/items/route'

type Topic = { domain: string; code: string; topic: string; count: number; firstId: string }
type Book = { rows: BankRow[]; topics: Topic[] }

/** The whole book, fetched once per browser session — switching tabs or filters never refetches. */
let CACHE: Book | null = null

const ZOOMS = [1, 1.15, 1.3, 1.5] as const
const ZOOM_KEY = 'sat-book-reader-zoom'

const asQuestion = (r: BankRow): Question => ({
  id: r.id,
  type: r.type,
  difficulty: r.difficulty.toLowerCase() as Question['difficulty'],
  prompt: r.prompt,
  equations: r.equations ?? undefined,
  image: r.image ?? undefined,
  domain: r.domain,
})

const toPick = (r: BankRow): Omit<BookPick, 'at'> => ({
  id: r.id,
  sourceId: r.source_id,
  topic: r.topic,
  topicCode: r.topic_code,
  number: r.number,
  difficulty: r.difficulty,
  type: r.type,
  hasImage: !!r.image,
  preview: r.prompt.replace(/\s+/g, ' ').slice(0, 160),
})

/**
 * Keeps a question mounted only while it is near the viewport, and holds the gap open at the
 * height it last measured. The page then scrolls like a PDF — nothing loads, nothing jumps —
 * while the browser only ever paints a couple of screens' worth of KaTeX and figures.
 */
function Lazy({ estimate, children }: { estimate: number; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [show, setShow] = useState(false)
  const h = useRef(estimate)
  const [, bump] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) setShow(true)
        else {
          const box = el.getBoundingClientRect()
          if (box.height > 60) h.current = box.height
          setShow(false)
          bump((n) => n + 1)
        }
      },
      { rootMargin: '1400px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <div ref={ref} style={show ? undefined : { height: h.current }}>
      {show ? children : null}
    </div>
  )
}

const BookCard = memo(function BookCard({
  row,
  picked,
  order,
  zoom,
  onToggle,
}: {
  row: BankRow
  picked: boolean
  order: number | null
  zoom: number
  onToggle: () => void
}) {
  const q = asQuestion(row)
  return (
    <article
      id={`qb-${row.id}`}
      className={`overflow-hidden rounded-2xl border bg-white ${picked ? 'border-green ring-2 ring-green/25' : 'border-line'}`}
    >
      <header
        onClick={onToggle}
        className={`flex cursor-pointer select-none flex-wrap items-center gap-2 border-b px-3 py-2 text-[11.5px] font-bold ${
          picked ? 'border-green/40 bg-green-mist/60' : 'border-line bg-bg-deep/40'
        }`}
        title={picked ? 'Mockdan olib tashlash' : 'Mockka qo‘shish'}
      >
        <span
          role="checkbox"
          aria-checked={picked}
          className={`flex size-[22px] shrink-0 items-center justify-center rounded-md border-2 ${
            picked ? 'border-green bg-green text-white' : 'border-ink-faint bg-white text-transparent'
          }`}
        >
          <Check size={14} strokeWidth={3} />
        </span>
        <span className="rounded-full bg-white px-2 py-0.5 text-ink-soft ring-1 ring-line">#{row.number}</span>
        <span className="text-ink">{row.topic_code} · {row.topic}</span>
        <span className="uppercase text-ink-faint">{row.difficulty}</span>
        {row.type === 'gridin' && <span className="text-ink-faint">yozma</span>}
        {row.image && <span className="text-ink-faint">chizmali</span>}
        {row.needs_check && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-amber-700">
            <AlertTriangle size={11} /> tekshirish kerak
          </span>
        )}
        <span className="ml-auto flex items-center gap-2">
          <span className="font-mono text-[10.5px] text-ink-faint">{row.source_id}</span>
          {picked && order != null && (
            <span className="rounded-full bg-green px-2 py-0.5 text-[11px] text-white">Mockda #{order}</span>
          )}
        </span>
      </header>
      <div className="px-4 py-4 sm:px-6" style={{ zoom }}>
        <div className="mx-auto max-w-[780px]">
          <QuestionStimulus question={q} withFigure textClassName="q-ink text-[16px] leading-[1.65] text-[#111]" plain />
          {row.type === 'gridin' ? (
            <div className="mt-4 inline-flex items-center gap-2 rounded-lg border-[1.5px] border-green bg-green-mist px-3 py-1.5 text-[14px] font-bold text-green-deep">
              Javob: {row.correct_value ?? '—'}
            </div>
          ) : (
            <div className="mt-4 flex flex-col gap-2.5">
              {(row.choices ?? []).map((c) => {
                const right = row.correct === c.id
                return (
                  <div
                    key={c.id}
                    className={`flex min-h-[44px] items-center gap-3 rounded-xl px-3 py-2 ${
                      right ? 'border-2 border-green bg-green-mist/70' : 'border border-line'
                    }`}
                  >
                    <span
                      className={`flex size-7 shrink-0 items-center justify-center rounded-full border text-[13px] font-bold ${
                        right ? 'border-green bg-green text-white' : 'border-ink-faint text-ink'
                      }`}
                    >
                      {c.id}
                    </span>
                    <span className="q-ink min-w-0 text-[15px] text-[#111]">
                      <ChoiceContent choice={c as Choice} plain />
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </article>
  )
})

/**
 * «Kitob ko'rinishi» — the SQB book as one long, uninterrupted scroll, the way a PDF reads.
 * The whole bank is fetched once (about a megabyte), then every filter, search and page of
 * scrolling happens in the browser with nothing to wait for. Tick questions as you go;
 * they pile up in the basket and become a DRAFT mock in the builder.
 */
export function BookReader({ onGoBuild }: { onGoBuild?: () => void } = {}) {
  const [book, setBook] = useState<Book | null>(CACHE)
  const [loading, setLoading] = useState(!CACHE)
  const [err, setErr] = useState<string | null>(null)
  const [domain, setDomain] = useState('')
  const [topic, setTopic] = useState('')
  const [diff, setDiff] = useState('')
  const [text, setText] = useState('')
  const [onlyPicked, setOnlyPicked] = useState(false)
  const [zoom, setZoom] = useState(1.15)
  const picked = useBookBasket()
  const topRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const z = Number(localStorage.getItem(ZOOM_KEY))
    if (ZOOMS.includes(z as (typeof ZOOMS)[number])) setZoom(z)
  }, [])
  const setZoomSaved = (z: number) => {
    setZoom(z)
    try {
      localStorage.setItem(ZOOM_KEY, String(z))
    } catch {}
  }

  const load = useCallback(async (force = false) => {
    if (CACHE && !force) {
      setBook(CACHE)
      return
    }
    setLoading(true)
    setErr(null)
    const r = await fetch('/api/admin/question-bank/all', { cache: 'no-store' }).catch(() => null)
    const d = r && r.ok ? await r.json().catch(() => null) : null
    setLoading(false)
    if (!d?.rows) return setErr('Kitobni yuklab bo‘lmadi. Qayta urinib ko‘ring.')
    CACHE = { rows: d.rows as BankRow[], topics: (d.topics ?? []) as Topic[] }
    setBook(CACHE)
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const pickedIds = useMemo(() => new Map(picked.map((p, i) => [p.id, i + 1])), [picked])
  const domains = useMemo(() => [...new Set((book?.topics ?? []).map((t) => t.domain))], [book])
  const topics = useMemo(
    () => (book?.topics ?? []).filter((t) => !domain || t.domain === domain),
    [book, domain],
  )

  const rows = useMemo(() => {
    const all = book?.rows ?? []
    const needle = text.trim().toLowerCase()
    let list = all.filter(
      (r) =>
        (!domain || r.domain === domain) &&
        (!topic || r.topic_code === topic) &&
        (!diff || r.difficulty === diff) &&
        (!needle || r.prompt.toLowerCase().includes(needle) || r.source_id.toLowerCase() === needle),
    )
    if (onlyPicked) {
      const order = new Map(picked.map((p, i) => [p.id, i]))
      list = list.filter((r) => order.has(r.id)).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
    }
    return list
  }, [book, domain, topic, diff, text, onlyPicked, picked])

  const toTop = () => topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const pickVisible = () => {
    // One mock holds at most 44 questions — ticking a whole chapter by accident is easy to do.
    if (rows.length > 50 && !confirm(`${rows.length} ta savol belgilanadi. Davom etasizmi?`)) return
    bookBasket.add(rows.map(toPick))
  }

  const chip = (on: boolean) =>
    `rounded-full px-3 py-1.5 text-[12.5px] font-bold transition-colors ${
      on ? 'bg-green text-white' : 'border border-line bg-white text-ink-soft hover:text-ink'
    }`

  return (
    <div ref={topRef} className="min-w-0 scroll-mt-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <BookOpen size={16} className="text-green" />
        <h3 className="text-[15px] font-extrabold text-ink">Kitob ko‘rinishi</h3>
        <p className="text-[12.5px] text-ink-soft">
          Butun kitob bir marta yuklanadi — keyin PDF’dagidek kutishsiz varaqlaysiz. Savol ustidagi sarlavhani bossangiz,
          u mockka qo‘shiladi.
        </p>
      </div>

      {loading && (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-line bg-white py-10 text-[13px] text-ink-soft">
          <Loader2 size={16} className="animate-spin text-green" /> Kitob yuklanmoqda — bir marta, keyin tez bo‘ladi…
        </div>
      )}
      {err && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-semibold text-red-700">
          {err}{' '}
          <button type="button" onClick={() => load(true)} className="underline">
            Qayta urinish
          </button>
        </div>
      )}

      {book && (
        <>
          {/* ------------------------------------------------ sticky toolbar */}
          <div className="sticky top-0 z-30 -mx-1 mb-3 rounded-xl border border-line bg-white/95 px-3 py-2.5 shadow-sm backdrop-blur">
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" className={chip(!domain)} onClick={() => { setDomain(''); setTopic(''); toTop() }}>
                Hammasi ({book.rows.length})
              </button>
              {domains.map((d) => (
                <button
                  key={d}
                  type="button"
                  className={chip(domain === d)}
                  onClick={() => { setDomain(domain === d ? '' : d); setTopic(''); toTop() }}
                >
                  {d}
                </button>
              ))}
              <span className="mx-1 h-5 w-px bg-line" />
              {(['Easy', 'Medium', 'Hard'] as const).map((d) => (
                <button key={d} type="button" className={chip(diff === d)} onClick={() => { setDiff(diff === d ? '' : d); toTop() }}>
                  {d}
                </button>
              ))}
              <label className="relative ml-auto">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-faint" />
                <input
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Matn yoki ID bo‘yicha qidirish…"
                  className="w-56 rounded-lg border border-line bg-white py-1.5 pl-8 pr-7 text-[13px] text-ink outline-none focus:border-green"
                />
                {text && (
                  <button type="button" onClick={() => setText('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-faint hover:text-ink">
                    <X size={13} />
                  </button>
                )}
              </label>
              <div className="flex items-center gap-0.5 rounded-lg border border-line px-1 py-0.5">
                <span className="px-1 text-[11px] font-bold text-ink-faint">O‘lcham</span>
                {ZOOMS.map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => setZoomSaved(z)}
                    className={`rounded-md px-2 py-1 text-[11.5px] font-bold ${zoom === z ? 'bg-green text-white' : 'text-ink-soft hover:text-ink'}`}
                  >
                    {Math.round(z * 100)}%
                  </button>
                ))}
              </div>
            </div>

            {topics.length > 1 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line pt-2">
                <span className="text-[11px] font-bold text-ink-faint">Mavzular:</span>
                {topics.map((t) => (
                  <button
                    key={`${t.domain}-${t.code}`}
                    type="button"
                    onClick={() => { setTopic(topic === t.code ? '' : t.code); toTop() }}
                    className={`rounded-full px-2.5 py-1 text-[11.5px] font-bold ${
                      topic === t.code ? 'bg-green-deep text-white' : 'border border-line bg-white text-ink-soft hover:text-ink'
                    }`}
                    title={t.topic}
                  >
                    {t.code} <span className="opacity-70">{t.count}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-2 text-[12px]">
              <b className="text-ink">{rows.length} ta savol ko‘rinmoqda</b>
              <button type="button" onClick={() => setOnlyPicked(!onlyPicked)} className={chip(onlyPicked)}>
                Faqat belgilanganlar ({picked.length})
              </button>
              <button
                type="button"
                onClick={pickVisible}
                className="rounded-lg border border-line px-2.5 py-1.5 text-[12px] font-bold text-ink-soft hover:text-ink"
              >
                Ko‘rinayotganlarni belgilash
              </button>
              <button
                type="button"
                onClick={() => load(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-[12px] font-bold text-ink-soft hover:text-ink"
                title="Kitobni bazadan qayta yuklash"
              >
                <RefreshCw size={12} /> Yangilash
              </button>
            </div>
          </div>

          {/* ------------------------------------------------- the book itself */}
          <div className="space-y-4">
            {rows.map((r) => (
              <Lazy key={`${r.id}-${zoom}`} estimate={r.image ? 520 : 300}>
                <BookCard
                  row={r}
                  picked={pickedIds.has(r.id)}
                  order={pickedIds.get(r.id) ?? null}
                  zoom={zoom}
                  onToggle={() => bookBasket.toggle(toPick(r))}
                />
              </Lazy>
            ))}
            {!rows.length && (
              <p className="rounded-xl border border-dashed border-line bg-bg-deep/30 px-3 py-8 text-center text-[13px] text-ink-soft">
                Bu filtrga mos savol yo‘q.
              </p>
            )}
          </div>

          {/* ------------------------------------------------------ pick bar */}
          {picked.length > 0 && (
            <div className="sticky bottom-2 z-30 mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-green bg-white/95 px-3 py-2 shadow-lg backdrop-blur">
              <ListChecks size={16} className="text-green" />
              <b className="text-[13px] text-ink">{picked.length} ta savol belgilandi</b>
              <span className="text-[12px] text-ink-faint">
                {picked.filter((x) => x.type === 'gridin').length} yozma · {picked.filter((x) => x.hasImage).length} chizmali
              </span>
              {onGoBuild && (
                <button type="button" onClick={onGoBuild} className="ml-auto rounded-lg bg-green px-3.5 py-1.5 text-[12.5px] font-bold text-white">
                  Mock tuzishga o‘tish →
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (confirm('Belgilangan savollar ro‘yxati tozalanadi. Davom etasizmi?')) bookBasket.clear()
                }}
                className={`rounded-lg border border-line px-3 py-1.5 text-[12.5px] font-semibold text-ink-soft hover:text-ink ${onGoBuild ? '' : 'ml-auto'}`}
              >
                Tozalash
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
