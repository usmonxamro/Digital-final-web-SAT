'use client'

import { useMockVocab } from '@/lib/use-mock-vocab'
import type { VocabEntry } from '@/lib/question-vocab'
import { useState } from 'react'
import Link from 'next/link'
import { Check, X, Minus, ChevronDown, Award, ArrowLeft, Home, Play } from 'lucide-react'
import { RichText } from '@/components/rich-text'
import { QuestionImage } from '@/components/question-image'
import { Math, MixedText } from '@/components/math'
import { ChoiceContent } from '@/components/choice-content'
import { Button } from '@/components/ui/button'
import { Certificate } from '@/components/certificate'
import { ReportQuestionButton } from '@/components/report-question'
import { DownloadTestPdfButton, PdfLockedNote } from '@/components/test-pdf'
import { QuestionVideoButton, useQuestionVideos, type VideoRelation } from '@/components/question-video'
import type { SectionResult } from '@/lib/scoring'
import type { Question } from '@/lib/test-data'

export type ReviewItem = {
  moduleLabel: string
  sectionKind: 'reading' | 'math'
  index: number
  question: Question
  answer?: string
  correct: boolean
  omitted: boolean
}

type ScoreReportProps = {
  studentName: string
  testTitle: string
  composite: number
  rw: SectionResult
  math: SectionResult
  elapsedLabel: string
  review: ReviewItem[]
  /** Full SAT is out of 1600; a single-subject scored test is out of 800. */
  outOf?: number
  /** When set, only this section's card is shown (single-subject test) instead of both. */
  singleSection?: 'reading' | 'math'
  /** Hide the official-style certificate for non-full tests, to avoid misrepresenting a partial test as a full SAT score. */
  showCertificateButton?: boolean
  /** Link to this mock's video analysis, when one exists. */
  videoHref?: string
  /** The teacher allowed downloading this mock's questions as a PDF. */
  pdfAllowed?: boolean
  /** PDF is enabled for this mock, but the student finished too fast to be offered it. */
  pdfLocked?: boolean
}

function StatusBadge({ item }: { item: ReviewItem }) {
  if (item.omitted) {
    return (
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-slate-100 text-slate-500">
        <Minus className="size-4" />
      </span>
    )
  }
  return item.correct ? (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-sm border border-green-300 bg-green-50 text-green-700">
      <Check className="size-4" />
    </span>
  ) : (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-sm border border-red-300 bg-red-50 text-red-700">
      <X className="size-4" />
    </span>
  )
}

function answerLabel(question: Question, answer?: string) {
  if (!answer) return 'Omitted'
  if (question.type === 'gridin') return answer
  const choice = question.choices?.find((c) => c.id === answer)
  return choice ? `${answer}` : answer
}

function correctLabel(question: Question) {
  if (question.type === 'gridin') return question.correctValue ?? ''
  return question.correct ?? ''
}

function VocabBlock({ words }: { words: VocabEntry[] }) {
  if (words.length === 0) return null
  return (
    <div className="mt-3 rounded-lg border border-orange-200 bg-orange-50/70 p-3">
      <p className="mb-2 text-xs font-extrabold uppercase tracking-wide text-orange-700">Lug‘at</p>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
        {words.map((v) => (
          <div key={v.w} className="flex gap-2">
            <dt className="font-bold text-[#0f172a]">{v.w}</dt>
            <dd className="text-[#475569]">— {v.uz}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function QuestionDetail({
  item,
  vocab,
  testTitle,
  video,
  watermark,
}: {
  item: ReviewItem
  vocab?: VocabEntry[]
  testTitle?: string
  video?: VideoRelation
  watermark?: string
}) {
  const q = item.question
  return (
    <div className="border-t border-[#e2e8f0] bg-[#f8fafc] p-4 sm:p-5">
      {q.passage && (
        <div className="mb-3 rounded-lg border border-[#e2e8f0] bg-white p-3 text-sm leading-relaxed text-[#334155]">
          <RichText text={q.passage} />
        </div>
      )}
      {q.equations?.map((eq) => (
        <div key={eq} className="my-1.5 [&_.katex-display]:!my-1">
          <Math tex={eq} display />
        </div>
      ))}
      {q.image && <QuestionImage src={q.image} scale={q.layout?.img?.scale} />}
      <div className="text-[15px] font-medium text-[#0f172a]">
        <RichText text={q.prompt} />
      </div>

      {q.choices && q.choices.length > 0 && (
        <div className="mt-3 flex flex-col gap-1.5">
          {q.choices.map((c) => {
            const isCorrect = c.id === q.correct
            const isChosen = c.id === item.answer
            return (
              <div
                key={c.id}
                className={`flex items-center gap-2 rounded-sm border px-3 py-1.5 text-sm ${
                  isCorrect
                    ? 'border-green-300 bg-green-50 text-green-800'
                    : isChosen
                      ? 'border-red-300 bg-red-50 text-red-800'
                      : 'border-[#e2e8f0] bg-white text-[#475569]'
                }`}
              >
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full border border-current text-[11px] font-bold">
                  {c.id}
                </span>
                <ChoiceContent choice={c} scale={q.layout?.choiceImg?.[c.id]?.scale} />
                {isCorrect && <span className="ml-auto text-xs font-semibold">To&apos;g&apos;ri javob</span>}
                {isChosen && !isCorrect && <span className="ml-auto text-xs font-semibold">Sizning javobingiz</span>}
              </div>
            )
          })}
        </div>
      )}

      {q.type === 'gridin' && (
        <div className="mt-3 flex flex-wrap gap-4 text-sm">
          <span>
            <span className="font-semibold text-[#475569]">Sizning javobingiz: </span>
            {item.answer ?? '\u2014 (o\u2018tkazib yuborilgan)'}
          </span>
          <span>
            <span className="font-semibold text-[#475569]">To&apos;g&apos;ri javob: </span>
            {q.correctValue}
          </span>
        </div>
      )}

      {q.explanation && (
        <p className="whitespace-pre-line mt-3 rounded-lg bg-white p-3 text-sm text-[#334155]"><MixedText text={q.explanation} /></p>
      )}
      {video && testTitle && q.id && (
        <QuestionVideoButton
          test={testTitle}
          questionId={q.id}
          relation={video}
          myLabel={`${item.moduleLabel} · ${item.index + 1}-savol`}
          watermark={watermark}
        />
      )}
      <VocabBlock words={vocab ?? []} />
    </div>
  )
}

export function ScoreReport({
  studentName,
  testTitle,
  composite,
  rw,
  math,
  elapsedLabel,
  review,
  outOf = 1600,
  singleSection,
  showCertificateButton = true,
  videoHref,
  pdfAllowed = false,
  pdfLocked = false,
}: ScoreReportProps) {
  const [openIndex, setOpenIndex] = useState<number | null>(null)
  const [showCertificate, setShowCertificate] = useState(false)
  // vocabulary: one small request, made only once the student opens a question (never during the exam)
  const vocabMap = useMockVocab(testTitle, openIndex !== null)
  // which questions have a video explanation (their own, or a twin's) — one small request
  const videos = useQuestionVideos(testTitle, review.map((r) => r.question.id ?? '').filter(Boolean))

  return (
    <div className="min-h-dvh bg-[#f8fafc] px-4 py-10 sm:px-8">
      <div className="mx-auto max-w-4xl">
        <Link
          href="/dashboard"
          className="mb-5 inline-flex items-center gap-2 rounded-2xl bg-[linear-gradient(135deg,#2563eb,#0ea5e9)] px-5 py-3 text-[15px] font-extrabold text-white shadow-[0_8px_22px_rgba(37,99,235,.35)] transition-transform hover:-translate-y-0.5 hover:shadow-[0_12px_28px_rgba(37,99,235,.45)]"
        >
          <ArrowLeft className="size-5" />
          Dashboard&apos;ga qaytish
        </Link>
        <div className="rounded-md border border-[#cbd5e1] bg-white p-8 text-center shadow-sm">
          <p className="text-sm font-semibold uppercase tracking-wide text-[#64748b]">Total Score</p>
          <p className="mt-2 text-6xl font-black text-[#0f172a]">{composite}</p>
          <p className="mt-1 text-sm text-[#64748b]">out of {outOf} &middot; completed in {elapsedLabel}</p>

          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SectionCard title="Reading and Writing" result={rw} skipped={singleSection === 'math'} review={review.filter((r) => r.sectionKind === 'reading')} />
            <SectionCard title="Math" result={math} skipped={singleSection === 'reading'} review={review.filter((r) => r.sectionKind === 'math')} />
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            {showCertificateButton && (
              <button
                type="button"
                onClick={() => setShowCertificate(true)}
                className="inline-flex items-center gap-2 rounded-2xl bg-[linear-gradient(135deg,#16a34a,#10b981)] px-6 py-3 text-[15px] font-extrabold text-white shadow-[0_8px_22px_rgba(22,163,74,.35)] transition-transform hover:-translate-y-0.5"
              >
                <Award className="size-5" />
                Sertifikat (PDF)
              </button>
            )}
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 rounded-2xl bg-[linear-gradient(135deg,#2563eb,#6366f1)] px-6 py-3 text-[15px] font-extrabold text-white shadow-[0_8px_22px_rgba(79,70,229,.35)] transition-transform hover:-translate-y-0.5"
            >
              <Home className="size-5" />
              Dashboard&apos;ga qaytish
            </Link>
          </div>
          {pdfLocked && <PdfLockedNote className="mt-5" />}
          {pdfAllowed && review.length > 0 && (
            <DownloadTestPdfButton
              className="mt-5 text-center"
              testTitle={testTitle}
              testLabel={testTitle}
              items={review.map((r) => ({ moduleLabel: r.moduleLabel, sectionKind: r.sectionKind, index: r.index, question: r.question }))}
            />
          )}
          {videoHref && <VideoAnalysisCta href={videoHref} />}
        </div>

        <div className="mt-8 overflow-hidden rounded-md border border-[#e2e8f0] bg-white shadow-sm">
          <div className="border-b border-[#e2e8f0] px-6 py-4">
            <h2 className="text-lg font-bold text-[#0f172a]">Question Review</h2>
            <p className="mt-1 text-xs text-[#64748b]">
              Yashil = to&apos;g&apos;ri, qizil = noto&apos;g&apos;ri, kulrang = o&apos;tkazib yuborilgan.
              Savolni ochish uchun ustiga bosing.
            </p>
          </div>

          <div className="grid grid-cols-[3rem_1fr_auto_auto_auto] items-center gap-2 border-b border-[#e2e8f0] bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-[#64748b] sm:px-6">
            <span>#</span>
            <span>Section</span>
            <span className="hidden sm:block">Your Answer</span>
            <span className="hidden sm:block">Correct</span>
            <span></span>
          </div>

          <div className="divide-y divide-[#e2e8f0]">
            {review.map((item, i) => {
              const isOpen = openIndex === i
              const prev = review[i - 1]
              const isNewModule = !prev || prev.moduleLabel !== item.moduleLabel
              const isMathStart = isNewModule && item.sectionKind === 'math' && prev?.sectionKind === 'reading'

              return (
                <div key={i}>
                  {isMathStart && (
                    <div className="border-y-2 border-[#0f172a] bg-[#eef1f5] px-4 py-2 text-center text-xs font-bold uppercase tracking-wide text-[#0f172a] sm:px-6">
                      Math bo&apos;limi boshlandi
                    </div>
                  )}
                  {isNewModule && (
                    <div className="bg-slate-50 px-4 py-2 text-xs font-bold uppercase tracking-wide text-[#334155] sm:px-6">
                      {item.moduleLabel}
                    </div>
                  )}
                  <div className="relative">
                  <button
                    type="button"
                    onClick={() => setOpenIndex(isOpen ? null : i)}
                    className="grid w-full grid-cols-[3rem_1fr_auto_auto_auto] items-center gap-2 py-3 pl-4 pr-[3.5rem] text-left transition-colors hover:bg-slate-50 sm:pl-6 sm:pr-[4.5rem]"
                  >
                    <span className="flex items-center gap-2">
                      <StatusBadge item={item} />
                    </span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 truncate text-sm font-semibold text-[#0f172a]">
                        Q{item.index + 1}
                        {item.question.id && videos?.available[item.question.id] && (
                          <Play className="size-3 fill-[#FF6600] text-[#FF6600]" aria-label="Video tahlil bor" />
                        )}
                      </span>
                      <span className="block truncate text-xs text-[#64748b]">{item.moduleLabel}</span>
                    </span>
                    <span className="hidden text-sm font-medium text-[#334155] sm:block">
                      {answerLabel(item.question, item.answer)}
                    </span>
                    <span className="hidden text-sm font-medium text-[#0f172a] sm:block">
                      {correctLabel(item.question)}
                    </span>
                    <ChevronDown
                      className={`size-4 text-[#94a3b8] transition-transform ${isOpen ? 'rotate-180' : ''}`}
                    />
                  </button>
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 sm:right-5">
                    <ReportQuestionButton testLabel={testTitle} moduleLabel={item.moduleLabel} qNumber={item.index + 1} question={item.question} />
                  </span>
                  </div>
                  {isOpen && (
                    <QuestionDetail
                      item={item}
                      vocab={item.question.id ? vocabMap[item.question.id] : undefined}
                      testTitle={testTitle}
                      video={item.question.id ? videos?.available[item.question.id] : undefined}
                      watermark={studentName}
                    />
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {showCertificate && (
        <Certificate
          studentName={studentName}
          testTitle={testTitle}
          composite={composite}
          rw={rw}
          math={math}
          review={review}
          onClose={() => setShowCertificate(false)}
        />
      )}
    </div>
  )
}

function SectionCard({ title, result, skipped, review = [] }: { title: string; result: SectionResult; skipped?: boolean; review?: ReviewItem[] }) {
  // Accuracy of each module separately (Module 1 decides which Module 2 the student gets).
  const modules: { label: string; correct: number; total: number }[] = []
  for (const r of review) {
    let m = modules.find((x) => x.label === r.moduleLabel)
    if (!m) modules.push((m = { label: r.moduleLabel, correct: 0, total: 0 }))
    m.total++
    if (r.correct) m.correct++
  }
  return (
    <div className={`rounded-md border border-[#e2e8f0] bg-[#f8fafc] p-4 text-left ${skipped ? 'opacity-70' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-[#0f172a]">{title}</p>
        {!skipped && result.route && (
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
              result.route === 'hard' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
            }`}
            title="Real SAT kabi: 1-modul natijasiga qarab 2-modulning qiyin yoki oson versiyasi beriladi"
          >
            2-modul: {result.route === 'hard' ? 'Qiyin (Harder)' : 'Oson (Easier)'}
          </span>
        )}
      </div>
      <p className="mt-1 text-3xl font-bold text-[#0f172a]">{result.scaled}</p>
      <p className="text-xs text-[#64748b]">out of 800</p>
      {skipped ? (
        <p className="mt-3 text-xs text-[#475569]">Bu bo&apos;lim topshirilmadi — minimal 200 ball beriladi.</p>
      ) : (
        <div className="mt-3 flex gap-3 text-xs text-[#475569]">
          <span className="flex items-center gap-1">
            <span className="size-2 rounded-full bg-green-500" /> {result.correct} correct
          </span>
          <span className="flex items-center gap-1">
            <span className="size-2 rounded-full bg-red-500" /> {result.incorrect} incorrect
          </span>
          <span className="flex items-center gap-1">
            <span className="size-2 rounded-full bg-slate-400" /> {result.omitted} omitted
          </span>
        </div>
      )}
      {!skipped && modules.length > 1 && (
        <div className="mt-3 space-y-1.5">
          {modules.map((m) => {
            const pct = m.total ? globalThis.Math.round((m.correct / m.total) * 100) : 0
            return (
              <div key={m.label} className="text-[11.5px] text-[#475569]">
                <div className="flex justify-between">
                  <span className="truncate">{m.label.replace(/^.*—\s*/, '')}</span>
                  <span className="font-semibold text-[#0f172a]">
                    {m.correct}/{m.total} · {pct}%
                  </span>
                </div>
                <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-[#e2e8f0]">
                  <div className="h-full rounded-full bg-[#0f172a]" style={{ width: `${pct}%` }} />
                </div>
              </div>
            )
          })}
        </div>
      )}
      {!skipped && result.route === 'easy' && (
        <p className="mt-3 rounded-md bg-amber-50 px-2.5 py-2 text-[11.5px] leading-snug text-amber-900">
          1-modulda to&apos;g&apos;ri javoblar kam bo&apos;lgani uchun 2-modulning oson versiyasi berildi. Real SAT&apos;dagidek bu yo&apos;lda maksimal ball
          ~{result.ceiling ?? 640}. Yuqori ball uchun 1-modulga ko&apos;proq e&apos;tibor bering.
        </p>
      )}
    </div>
  )
}

/** "Watch the video analysis" call-to-action under a finished test's score. */
export function VideoAnalysisCta({ href }: { href: string }) {
  return (
    <a
      href={href}
      className="mt-6 flex items-center gap-4 rounded-xl border border-[#fed7aa] bg-[linear-gradient(120deg,#fff7ed,#ffedd5)] p-4 text-left transition-shadow hover:shadow-md"
    >
      <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#FF6600] text-white shadow-[0_6px_20px_rgba(255,102,0,0.35)]">
        <Play className="ml-0.5 size-5 fill-current" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-extrabold text-[#7c2d12]">Video tahlilni ko&apos;ring</span>
        <span className="block text-[12.5px] text-[#9a3412]">Har bir savol ustoz tomonidan tushuntirilgan</span>
      </span>
    </a>
  )
}
