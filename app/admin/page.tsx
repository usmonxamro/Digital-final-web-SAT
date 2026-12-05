'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { SupportPanel } from '@/components/admin/support-panel'
import { NotifyPanel } from '@/components/admin/notify-panel'
import { ReportsPanel } from '@/components/admin/reports-panel'
import { GroupsPanel } from '@/components/admin/groups-panel'
import { CourseBannersPanel } from '@/components/admin/course-banners-panel'
import { MockBuilderPanel } from '@/components/admin/mock-builder'
import { MonitorPanel } from '@/components/admin/monitor-panel'
import { BotSyncPanel } from '@/components/admin/bot-sync-panel'
import { VocabPanel } from '@/components/admin/vocab-panel'
import { StudentsPanel } from '@/components/admin/students-panel'
import { BotTestPicker, type PickedBotTest } from '@/components/admin/bot-test-picker'
import { ModuleMinutesField, defaultMinutes, type ModuleMinutes } from '@/components/admin/module-minutes'
import { ThemeSwitch } from '@/components/marketing/theme-switch'
import {
  ArrowLeft,
  MessageSquare,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  UploadCloud,
  ListChecks,
  PenSquare,
  Search,
  Trash2,
  ChevronRight,
  LayoutList,
  BarChart3,
  ShieldCheck,
  Lock,
  Globe,
  Users,
  Pencil,
  Bell,
  Flag,
  X,
  ClipboardList,
  Link2,
  TrendingUp,
  Megaphone,
  Languages,
  Shuffle,
  Activity,
} from 'lucide-react'
import { AdminGate } from '@/components/admin/admin-gate'
import { MocksPanel } from '@/components/admin/mocks-panel'
import { StatsPanel } from '@/components/admin/stats-panel'
import { UsersPanel } from '@/components/admin/users-panel'
import { AdminsPanel } from '@/components/admin/admins-panel'
import { ModuleImportCard } from '@/components/admin/module-import-card'
import { BookBankImport } from '@/components/admin/book-bank-import'
import { BookBankBrowser } from '@/components/admin/book-bank-browser'
import { BookPickFlow } from '@/components/admin/book-pick-flow'
import { useBookBasket } from '@/components/admin/book-basket'
import { ChoiceImageRow, uploadQuestionImage } from '@/components/admin/choice-image-slot'
import { AnswerEntry, AnswerSheet, type AnswerSection } from '@/components/admin/answer-entry'
import { PublishActions } from '@/components/admin/publish-actions'
import { SectionAccessPicker, newMockOptions, type Placement } from '@/components/admin/section-access'
import { validateQuestions } from '@/lib/admin-schema'
import { confirmDiscard, countPictures, useLeaveGuard, useUnsavedChanges } from '@/lib/admin-unsaved'
import { parseLatexQuestions, type LatexImportWarning } from '@/lib/latex-import'
import { parseTableQuestions, TABLE_TEMPLATE_CSV, type TableImportWarning } from '@/lib/table-import'
import type { Question, SectionKind } from '@/lib/test-data'
import { DEFAULT_CUTOFFS } from '@/lib/adaptive'
import type { MockTestSummary } from '@/app/api/tests/route'
import { activeCourseGroups, groupBySlug } from '@/lib/course-groups'
import { useCourseGroups } from '@/components/use-course-groups'

/* ------------------------------- shared bits ------------------------------ */

async function saveModule(opts: {
  kind: SectionKind
  questions: Question[]
  testLabel: string
  moduleNumber?: 1 | 2
  moduleLevel?: 'easy' | 'hard'
  /** false for the general skill bank, which is purely additive — never wipe it. */
  replace?: boolean
}): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch('/api/admin/questions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: opts.kind,
        questions: opts.questions,
        testLabel: opts.testLabel,
        moduleNumber: opts.moduleNumber,
        moduleLevel: opts.moduleLevel,
        // Mock creation/editing always "sets this module to exactly this"
        // (safe against duplicate submits); the skill bank stays additive.
        replace: opts.replace ?? true,
      }),
    })
    const data = await res.json()
    if (!res.ok) return { ok: false, message: data.error ?? 'Saqlashda xatolik yuz berdi.' }
    const kept = data.keptKeys ? ` · ${data.keptKeys} ta javob kaliti saqlab qolindi` : ''
    const lost = data.replacedExisting && data.missingKeys ? ` · ⚠ ${data.missingKeys} ta savolda javob kaliti yo'q (pastdagi jadvalda kiriting)` : ''
    return { ok: true, message: `${data.inserted} ta savol saqlandi${kept}${lost}.` }
  } catch {
    return { ok: false, message: "Server bilan bog'lanib bo'lmadi." }
  }
}

/** Copies a Telegram-bot test's answer key onto the mock that was just saved, and links the two (stats merge). */
async function applyBotKeys(label: string, code: string): Promise<{ ok: boolean; message: string }> {
  const post = async (url: string, body: object) => {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    return { ok: res.ok, d: await res.json().catch(() => ({})) }
  }
  try {
    const pv = await post('/api/admin/bot-sync', { action: 'preview', code, label })
    if (!pv.ok) return { ok: false, message: pv.d.error ?? 'Bot kalitini solishtirib bo‘lmadi.' }
    const patches = (pv.d.patches ?? []) as unknown[]
    if (patches.length > 0) {
      const sv = await post('/api/admin/questions/batch-answers', { answers: patches })
      if (!sv.ok) return { ok: false, message: sv.d.error ?? 'Javoblarni saqlab bo‘lmadi.' }
    }
    const lk = await post('/api/admin/bot-sync', { action: 'link', code, label })
    if (!lk.ok) return { ok: false, message: lk.d.error ?? 'Botga bog‘lab bo‘lmadi.' }
    return { ok: true, message: `${pv.d.siteCount} ta javob botdan olindi va mock botdagi testga ulandi.` }
  } catch {
    return { ok: false, message: "Server bilan bog'lanib bo'lmadi." }
  }
}

async function saveTestConfig(opts: {
  testLabel: string
  subject: 'full' | 'math' | 'english'
  mathLayout?: 'modules' | 'sequential'
  moduleMinutes?: ModuleMinutes
}) {
  try {
    await fetch('/api/admin/test-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        testLabel: opts.testLabel,
        subject: opts.subject,
        scored: true,
        placement: 'mock',
        sections: newMockOptions.sections,
        access: newMockOptions.access,
        pdfDownload: newMockOptions.pdf,
        // The old per-subject pair mirrors the first module of each subject (older code still reads it).
        englishModuleMinutes: opts.moduleMinutes?.rw1 ?? 32,
        mathModuleMinutes: opts.moduleMinutes?.m1 ?? (opts.moduleMinutes?.seq ? Math.round(opts.moduleMinutes.seq / 2) : 35),
        ...(opts.moduleMinutes ? { moduleMinutes: opts.moduleMinutes } : {}),
        mathLayout: opts.mathLayout ?? 'modules',
        // A freshly saved mock starts as a draft: check it in the exam
        // preview ("Check it now"), fix the layout, then Publish.
        published: false,
      }),
    })
  } catch {
    // Non-fatal — the test still works with default settings.
  }
}

/** Registers "JSON pasted but the mock is not saved yet" with the leave guard (renders nothing). */
function NewMockGuard({ lists, saved }: { lists: (Question[] | null)[]; saved: boolean }) {
  const filled = lists.filter((l): l is Question[] => !!l)
  const pics = filled.reduce((n, l) => n + countPictures(l), 0)
  useUnsavedChanges(
    'new-mock-form',
    saved ? 0 : filled.length,
    `Yangi mock: ${filled.length} ta modul JSON'i kiritilgan${pics ? `, ${pics} ta savolda rasm` : ''}, hali saqlanmagan`,
  )
  return null
}

function ResultBanner({ result }: { result: { ok: boolean; message: string } | null }) {
  if (!result) return null
  return (
    <div
      className={`flex items-start gap-2 text-[12.5px] mt-3 font-semibold ${
        result.ok ? 'text-green-deep' : 'text-red-600'
      }`}
    >
      {result.ok ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" /> : <AlertTriangle size={14} className="mt-0.5 shrink-0" />}
      {result.message}
    </div>
  )
}

/** Shown right after a mock is saved: loads EVERY module of the mock and
 *  renders them all on one page (scroll down for the next module — no tabs),
 *  as a single answer sheet that is submitted in one request at the end. */
function PostSaveAnswerEntry({
  testLabel,
  targets,
}: {
  testLabel: string
  targets: ModuleTarget[]
}) {
  const [sections, setSections] = useState<AnswerSection[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setErrorMsg(null)
    Promise.all(
      targets.map(async (t) => {
        const params = new URLSearchParams({ testLabel, kind: t.kind })
        if (t.moduleNumber) params.set('module', String(t.moduleNumber))
        if (t.moduleLevel) params.set('level', t.moduleLevel)
        const d = await fetch(`/api/admin/questions?${params.toString()}`).then((r) => r.json())
        return {
          key: `${t.kind}-${t.moduleNumber ?? 'seq'}${t.moduleLevel ?? ''}`,
          label: t.label,
          questions: (d.questions ?? []) as (Question & { id: string })[],
        } satisfies AnswerSection
      }),
    )
      .then((s) => {
        if (!cancelled) setSections(s.filter((x) => x.questions.length > 0))
      })
      .catch(() => {
        if (!cancelled) setErrorMsg("Savollarni yuklab bo'lmadi.")
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testLabel])

  return (
    <div className="mt-5 border-t border-line pt-4 pb-20">
      <PublishActions testLabel={testLabel} variant="floating" />
      <div className="text-[13px] font-bold text-ink-soft mb-1">
        {sections && sections.length > 0 && sections.every((sec) => sec.questions.every((q) => !!(q.correct || q.correctValue)))
          ? "JSON'dagi javoblar saqlandi — tekshirib chiqing (kerak bo'lsa o'zgartiring)"
          : "Endi to'g'ri javoblarni kiriting"}
      </div>
      <p className="text-[12px] text-ink-faint mb-3">
        Barcha modullar pastma-past turibdi. Hammasini belgilab bo&apos;lgach, eng pastdagi tugmani bosing —
        hamma javoblar bir martada saqlanadi.
      </p>
      {loading ? (
        <div className="flex items-center gap-2 text-[12.5px] text-ink-faint py-3">
          <Loader2 size={14} className="animate-spin" /> Yuklanmoqda...
        </div>
      ) : errorMsg ? (
        <div className="text-[12.5px] text-red-600">{errorMsg}</div>
      ) : !sections || sections.length === 0 ? (
        <p className="text-[12.5px] text-ink-faint">Savollar topilmadi.</p>
      ) : (
        <AnswerSheet key={testLabel} sections={sections} raised />
      )}
    </div>
  )
}

function MockNameField({ value, onChange, right }: { value: string; onChange: (v: string) => void; right?: React.ReactNode }) {
  return (
    <div className="mb-4">
      <label className="block text-[12px] font-bold text-ink-soft mb-1.5">Mock nomi</label>
      <div className="flex gap-2">
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Masalan: Practice Test 3"
          className="w-full px-3 py-2.5 rounded-[9px] border border-line text-[13.5px] focus:outline-none focus:border-green"
        />
        {right}
      </div>
    </div>
  )
}

/* ------------------------------ Full mock form ----------------------------- */

/** "Where does this mock go, and is it free?" — applies to the next mock saved below. */
function NewMockPlacement() {
  const [v, setV] = useState<Placement>({ sections: newMockOptions.sections, access: newMockOptions.access, pdf: newMockOptions.pdf })
  return (
    <div className="mb-5 rounded-3xl border border-line bg-white p-4 shadow-[0_6px_24px_rgba(0,0,0,.04)]">
      <div className="mb-2.5 text-[12px] font-extrabold uppercase tracking-wide text-ink-faint">Bo&apos;lim va kirish rejimi</div>
      <SectionAccessPicker
        sections={v.sections}
        access={v.access}
        pdf={v.pdf}
        onChange={(n) => {
          newMockOptions.sections = n.sections
          newMockOptions.access = n.access
          newMockOptions.pdf = n.pdf
          setV(n)
        }}
      />
    </div>
  )
}

function FullMockForm() {
  const [mockName, setMockName] = useState('')
  const [minutes, setMinutes] = useState<ModuleMinutes>(() => defaultMinutes(['rw1', 'rw2', 'm1', 'm2']))
  const [eng1, setEng1] = useState<Question[] | null>(null)
  const [eng2, setEng2] = useState<Question[] | null>(null)
  const [math1, setMath1] = useState<Question[] | null>(null)
  const [math2, setMath2] = useState<Question[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [savedLabel, setSavedLabel] = useState<string | null>(null)

  const ready = mockName.trim() && eng1 && eng2 && math1 && math2

  async function handleSave() {
    if (!ready || !eng1 || !eng2 || !math1 || !math2) return
    setSaving(true)
    setResult(null)
    setSavedLabel(null)
    const label = mockName.trim()
    await saveTestConfig({ testLabel: label, subject: 'full', moduleMinutes: minutes })
    const results = await Promise.all([
      saveModule({ kind: 'reading', questions: eng1, testLabel: label, moduleNumber: 1 }),
      saveModule({ kind: 'reading', questions: eng2, testLabel: label, moduleNumber: 2 }),
      saveModule({ kind: 'math', questions: math1, testLabel: label, moduleNumber: 1 }),
      saveModule({ kind: 'math', questions: math2, testLabel: label, moduleNumber: 2 }),
    ])
    const failed = results.find((r) => !r.ok)
    setResult(
      failed
        ? { ok: false, message: failed.message }
        : { ok: true, message: `"${label}" mock to'liq saqlandi — 27+27 R&W, 22+22 Math.` },
    )
    if (!failed) setSavedLabel(label)
    setSaving(false)
  }

  return (
    <div>
      <NewMockGuard lists={[eng1, eng2, math1, math2]} saved={!!savedLabel} />
      <MockNameField value={mockName} onChange={setMockName} />
      <ModuleMinutesField keys={['rw1', 'rw2', 'm1', 'm2']} value={minutes} onChange={setMinutes} />
      <div className="text-[12.5px] font-bold text-ink-soft mb-2">English savollarini JSON variantini tashlang</div>
      <div className="grid sm:grid-cols-2 gap-3 mb-4">
        <ModuleImportCard title="1-M — SAT English 1-moduldagi 27 ta savol" expectedCount={27} onChange={setEng1} />
        <ModuleImportCard title="2-M — SAT English 2-moduldagi 27 ta savol" expectedCount={27} onChange={setEng2} />
      </div>
      <div className="text-[12.5px] font-bold text-ink-soft mb-2">Math savollarini JSON variantini tashlang</div>
      <div className="grid sm:grid-cols-2 gap-3 mb-4">
        <ModuleImportCard title="1-M — SAT Math 1-moduldagi 22 ta savol" expectedCount={22} onChange={setMath1} />
        <ModuleImportCard title="2-M — SAT Math 2-moduldagi 22 ta savol" expectedCount={22} onChange={setMath2} />
      </div>
      <button
        onClick={handleSave}
        disabled={!ready || saving}
        className="w-full py-3 rounded-[10px] font-bold text-[14px] text-white flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed bg-[linear-gradient(135deg,var(--green-deep),var(--green)_65%,var(--green-bright))]"
      >
        {saving ? <Loader2 size={16} className="animate-spin" /> : <UploadCloud size={16} />}
        {saving ? 'Saqlanmoqda...' : 'Full mockni saqlash'}
      </button>
      <ResultBanner result={result} />
      {savedLabel && (
        <PostSaveAnswerEntry
          testLabel={savedLabel}
          targets={[
            { kind: 'reading', moduleNumber: 1, label: 'Eng 1-Modul' },
            { kind: 'reading', moduleNumber: 2, label: 'Eng 2-Modul' },
            { kind: 'math', moduleNumber: 1, label: 'Math 1-Modul' },
            { kind: 'math', moduleNumber: 2, label: 'Math 2-Modul' },
          ]}
        />
      )}
    </div>
  )
}

/* --------------------------------- Math form -------------------------------- */

function MathMockForm() {
  const [layout, setLayout] = useState<'modules' | 'sequential'>('modules')
  const [mockName, setMockName] = useState('')
  const [minutes, setMinutes] = useState<ModuleMinutes>(() => defaultMinutes(['m1', 'm2', 'seq']))
  const [math1, setMath1] = useState<Question[] | null>(null)
  const [math2, setMath2] = useState<Question[] | null>(null)
  const [mathAll, setMathAll] = useState<Question[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [savedLabel, setSavedLabel] = useState<string | null>(null)
  const [botTest, setBotTest] = useState<PickedBotTest | null>(null)
  const [keysFromBot, setKeysFromBot] = useState(false)

  const ready = mockName.trim() && (layout === 'modules' ? math1 && math2 : mathAll)

  async function handleSave() {
    if (!ready) return
    setSaving(true)
    setResult(null)
    setSavedLabel(null)
    setKeysFromBot(false)
    const label = mockName.trim()
    await saveTestConfig({
      testLabel: label,
      subject: 'math',
      mathLayout: layout,
      moduleMinutes: layout === 'modules' ? { m1: minutes.m1, m2: minutes.m2 } : { seq: minutes.seq },
    })

    const results =
      layout === 'modules'
        ? await Promise.all([
            saveModule({ kind: 'math', questions: math1!, testLabel: label, moduleNumber: 1 }),
            saveModule({ kind: 'math', questions: math2!, testLabel: label, moduleNumber: 2 }),
          ])
        : [await saveModule({ kind: 'math', questions: mathAll!, testLabel: label })]

    const failed = results.find((r) => !r.ok)
    if (failed) {
      setResult({ ok: false, message: failed.message })
    } else if (botTest) {
      // The answers come from the bot's test: nothing to type in.
      const applied = await applyBotKeys(label, botTest.code)
      if (applied.ok) {
        setKeysFromBot(true)
        setResult({ ok: true, message: `"${label}" Math mock saqlandi. ${applied.message}` })
      } else {
        setResult({ ok: false, message: `"${label}" saqlandi, lekin bot kaliti qo'llanmadi: ${applied.message} Javoblarni qo'lda kiriting.` })
      }
      setSavedLabel(label)
    } else {
      setResult({ ok: true, message: `"${label}" Math mock saqlandi.` })
      setSavedLabel(label)
    }
    setSaving(false)
  }

  return (
    <div>
      <NewMockGuard lists={[math1, math2, mathAll]} saved={!!savedLabel} />
      <div className="mb-4">
        <div className="text-[12px] font-bold text-ink-soft mb-2">Tuzilishi</div>
        <div className="flex gap-2">
          <button
            onClick={() => setLayout('modules')}
            className={`flex-1 px-3.5 py-2.5 rounded-lg text-[12.5px] font-semibold border transition-colors text-left ${
              layout === 'modules' ? 'bg-ink text-white border-ink' : 'border-line text-ink-soft hover:border-green'
            }`}
          >
            2 modulli (haqiqiy standart)
            <div className={`text-[11px] font-normal mt-0.5 ${layout === 'modules' ? 'text-white/70' : 'text-ink-faint'}`}>
              22 + 22 ta savol, har biri alohida vaqt bilan
            </div>
          </button>
          <button
            onClick={() => setLayout('sequential')}
            className={`flex-1 px-3.5 py-2.5 rounded-lg text-[12.5px] font-semibold border transition-colors text-left ${
              layout === 'sequential' ? 'bg-ink text-white border-ink' : 'border-line text-ink-soft hover:border-green'
            }`}
          >
            Ketma-ket 44 talik
            <div className={`text-[11px] font-normal mt-0.5 ${layout === 'sequential' ? 'text-white/70' : 'text-ink-faint'}`}>
              1 dan 44 gacha bitta uzluksiz blok
            </div>
          </button>
        </div>
      </div>

      <MockNameField
        value={mockName}
        onChange={setMockName}
        right={
          <BotTestPicker
            expectedCount={44}
            hint="Faqat 44 talik testlar tanlanadi. 20, 22, 31 talik va boshqa hajmdagilar uchun «Vazifa qo'shish» bo'limidan foydalaning."
            onPick={(t) => {
              setBotTest(t)
              if (!mockName.trim() && t.name) setMockName(t.name)
            }}
          />
        }
      />
      {botTest && (
        <div className="-mt-2 mb-4 flex items-center gap-2 rounded-lg bg-green-mist px-3 py-2 text-[12.5px] text-green-deep font-bold">
          Javoblar botdagi &quot;{botTest.name ?? botTest.code}&quot; testidan olinadi ({botTest.questionCount} ta) — qo&apos;lda kiritish shart emas.
          <button onClick={() => setBotTest(null)} className="ml-auto underline font-semibold">bekor qilish</button>
        </div>
      )}

      <ModuleMinutesField key={layout} keys={layout === 'modules' ? ['m1', 'm2'] : ['seq']} value={minutes} onChange={setMinutes} />

      {layout === 'modules' ? (
        <div className="grid sm:grid-cols-2 gap-3 mb-4">
          <ModuleImportCard title="1-M — SAT Math 1-moduldagi 22 ta savol" expectedCount={22} onChange={setMath1} />
          <ModuleImportCard title="2-M — SAT Math 2-moduldagi 22 ta savol" expectedCount={22} onChange={setMath2} />
        </div>
      ) : (
        <div className="mb-4">
          <ModuleImportCard title="SAT Math 44 ta savol (ketma-ket, 1..44)" expectedCount={44} onChange={setMathAll} />
        </div>
      )}

      <button
        onClick={handleSave}
        disabled={!ready || saving}
        className="w-full py-3 rounded-[10px] font-bold text-[14px] text-white flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed bg-[linear-gradient(135deg,var(--green-deep),var(--green)_65%,var(--green-bright))]"
      >
        {saving ? <Loader2 size={16} className="animate-spin" /> : <UploadCloud size={16} />}
        {saving ? 'Saqlanmoqda...' : 'Math mockni saqlash'}
      </button>
      <ResultBanner result={result} />
      {savedLabel && !keysFromBot && (
        <PostSaveAnswerEntry
          testLabel={savedLabel}
          targets={
            layout === 'modules'
              ? [
                  { kind: 'math', moduleNumber: 1, label: 'Math 1-Modul' },
                  { kind: 'math', moduleNumber: 2, label: 'Math 2-Modul' },
                ]
              : [{ kind: 'math', label: 'Math (44 ta, ketma-ket)' }]
          }
        />
      )}
    </div>
  )
}

/* -------------------------------- English form ------------------------------ */

function EnglishMockForm() {
  const [mockName, setMockName] = useState('')
  const [minutes, setMinutes] = useState<ModuleMinutes>(() => defaultMinutes(['rw1', 'rw2']))
  const [eng1, setEng1] = useState<Question[] | null>(null)
  const [eng2, setEng2] = useState<Question[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [savedLabel, setSavedLabel] = useState<string | null>(null)

  const ready = mockName.trim() && eng1 && eng2

  async function handleSave() {
    if (!ready || !eng1 || !eng2) return
    setSaving(true)
    setResult(null)
    setSavedLabel(null)
    const label = mockName.trim()
    await saveTestConfig({ testLabel: label, subject: 'english', moduleMinutes: { rw1: minutes.rw1, rw2: minutes.rw2 } })
    const results = await Promise.all([
      saveModule({ kind: 'reading', questions: eng1, testLabel: label, moduleNumber: 1 }),
      saveModule({ kind: 'reading', questions: eng2, testLabel: label, moduleNumber: 2 }),
    ])
    const failed = results.find((r) => !r.ok)
    setResult(
      failed ? { ok: false, message: failed.message } : { ok: true, message: `"${label}" English mock saqlandi.` },
    )
    if (!failed) setSavedLabel(label)
    setSaving(false)
  }

  return (
    <div>
      <NewMockGuard lists={[eng1, eng2]} saved={!!savedLabel} />
      <MockNameField value={mockName} onChange={setMockName} />
      <ModuleMinutesField keys={['rw1', 'rw2']} value={minutes} onChange={setMinutes} />
      <div className="grid sm:grid-cols-2 gap-3 mb-4">
        <ModuleImportCard title="1-M — SAT English 1-moduldagi 27 ta savol" expectedCount={27} onChange={setEng1} />
        <ModuleImportCard title="2-M — SAT English 2-moduldagi 27 ta savol" expectedCount={27} onChange={setEng2} />
      </div>
      <button
        onClick={handleSave}
        disabled={!ready || saving}
        className="w-full py-3 rounded-[10px] font-bold text-[14px] text-white flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed bg-[linear-gradient(135deg,var(--green-deep),var(--green)_65%,var(--green-bright))]"
      >
        {saving ? <Loader2 size={16} className="animate-spin" /> : <UploadCloud size={16} />}
        {saving ? 'Saqlanmoqda...' : 'English mockni saqlash'}
      </button>
      <ResultBanner result={result} />
      {savedLabel && (
        <PostSaveAnswerEntry
          testLabel={savedLabel}
          targets={[
            { kind: 'reading', moduleNumber: 1, label: 'Eng 1-Modul' },
            { kind: 'reading', moduleNumber: 2, label: 'Eng 2-Modul' },
          ]}
        />
      )}
    </div>
  )
}

/* ----------------------------- Adaptive mock form -------------------------- */

function AdaptiveMockForm() {
  const [subject, setSubject] = useState<'full' | 'math' | 'english'>('full')
  const [mockName, setMockName] = useState('')
  const [minutes, setMinutes] = useState<ModuleMinutes>({ rw1: 32, rw2: 32, m1: 35, m2: 35 })
  const [cut, setCut] = useState({ reading: String(DEFAULT_CUTOFFS.reading), math: String(DEFAULT_CUTOFFS.math) })
  const [boxes, setBoxes] = useState<Record<string, Question[] | null>>({})
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [savedLabel, setSavedLabel] = useState<string | null>(null)

  const targets = useMemo(() => adaptiveTargets(subject), [subject])
  const keyOf = (t: ModuleTarget) => `${t.kind}-${t.moduleNumber}${t.moduleLevel ?? ''}`
  const ready = !!mockName.trim() && targets.every((t) => boxes[keyOf(t)])
  const minuteKeys: ('rw1' | 'rw2' | 'm1' | 'm2')[] = subject === 'full' ? ['rw1', 'rw2', 'm1', 'm2'] : subject === 'math' ? ['m1', 'm2'] : ['rw1', 'rw2']

  async function handleSave() {
    if (!ready) return
    setSaving(true)
    setResult(null)
    setSavedLabel(null)
    const label = mockName.trim()
    try {
      const res = await fetch('/api/admin/test-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          testLabel: label,
          subject,
          scored: true,
          placement: 'mock',
          sections: newMockOptions.sections,
          access: newMockOptions.access,
          pdfDownload: newMockOptions.pdf,
          englishModuleMinutes: minutes.rw1 ?? 32,
          mathModuleMinutes: minutes.m1 ?? 35,
          moduleMinutes: Object.fromEntries(minuteKeys.map((k) => [k, minutes[k]])),
          mathLayout: 'modules',
          adaptive: true,
          adaptiveCutoffs: { reading: Number(cut.reading), math: Number(cut.math) },
          published: false,
        }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error ?? 'Sozlamani saqlab bo‘lmadi.')
      for (const t of targets) {
        const r = await saveModule({ kind: t.kind, questions: boxes[keyOf(t)]!, testLabel: label, moduleNumber: t.moduleNumber, moduleLevel: t.moduleLevel })
        if (!r.ok) throw new Error(`${t.label}: ${r.message}`)
      }
      setResult({ ok: true, message: `"${label}" adaptiv mock qoralama sifatida saqlandi.` })
      setSavedLabel(label)
    } catch (e) {
      setResult({ ok: false, message: e instanceof Error ? e.message : "Server bilan bog'lanib bo'lmadi." })
    }
    setSaving(false)
  }

  const cutInput = 'w-20 px-2.5 py-2 rounded-[9px] border border-line text-[13.5px] text-center font-bold focus:outline-none focus:border-green'
  return (
    <div>
      <NewMockGuard lists={targets.map((t) => boxes[keyOf(t)] ?? null)} saved={!!savedLabel} />
      <MockNameField value={mockName} onChange={setMockName} />
      <div className="mb-4 flex flex-wrap gap-2">
        {([['full', 'English + Math'], ['english', 'Faqat English'], ['math', 'Faqat Math']] as const).map(([k, name]) => (
          <button key={k} type="button" onClick={() => setSubject(k)} className={`rounded-lg border px-3 py-2 text-[12.5px] font-bold ${subject === k ? 'border-green bg-green-mist text-green-deep' : 'border-line text-ink-soft'}`}>
            {name}
          </button>
        ))}
      </div>
      <ModuleMinutesField keys={minuteKeys} value={minutes} onChange={setMinutes} />
      <div className="mb-4 rounded-xl border border-line p-3.5">
        <div className="mb-2 text-[12px] font-bold text-ink-soft">1-modulda kamida nechta to&apos;g&apos;ri javob bo&apos;lsa hard 2-modul ochiladi</div>
        <div className="flex flex-wrap gap-5 text-[12.5px] text-ink-soft">
          {subject !== 'math' && (
            <label className="flex items-center gap-2">English (27 dan)<input className={cutInput} inputMode="numeric" value={cut.reading} onChange={(e) => setCut((c) => ({ ...c, reading: e.target.value }))} /></label>
          )}
          {subject !== 'english' && (
            <label className="flex items-center gap-2">Math (22 dan)<input className={cutInput} inputMode="numeric" value={cut.math} onChange={(e) => setCut((c) => ({ ...c, math: e.target.value }))} /></label>
          )}
        </div>
      </div>
      <div className="grid sm:grid-cols-3 gap-3 mb-4">
        {targets.map((t) => (
          <ModuleImportCard key={keyOf(t)} title={t.label} expectedCount={t.kind === 'math' ? 22 : 27} onChange={(q) => setBoxes((b) => ({ ...b, [keyOf(t)]: q }))} />
        ))}
      </div>
      <button
        onClick={handleSave}
        disabled={!ready || saving}
        className="w-full py-3 rounded-[10px] font-bold text-[14px] text-white flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed bg-[linear-gradient(135deg,var(--green-deep),var(--green)_65%,var(--green-bright))]"
      >
        {saving ? <Loader2 size={16} className="animate-spin" /> : <UploadCloud size={16} />}
        {saving ? 'Saqlanmoqda...' : 'Adaptiv mockni saqlash'}
      </button>
      <ResultBanner result={result} />
      {savedLabel && <PostSaveAnswerEntry testLabel={savedLabel} targets={targets} />}
    </div>
  )
}

/* ------------------------------ Task (vazifa) form -------------------------- */

/**
 * A "vazifa": any number of questions, no 800/1600 score, no fixed time. The student's clock
 * counts UP. An optional suggested time ("Tavsiya etilgan vaqt") is shown once on the start screen.
 * It is attached to a course group right here (or left unattached and attached later in Mocklar).
 */
function TaskForm() {
  const [name, setName] = useState('')
  const [subject, setSubject] = useState<'math' | 'english'>('math')
  const [groups, setGroups] = useState<string[]>([])
  const [minutes, setMinutes] = useState('')
  const [questions, setQuestions] = useState<Question[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [savedLabel, setSavedLabel] = useState<string | null>(null)
  const [botTest, setBotTest] = useState<PickedBotTest | null>(null)
  const [keysFromBot, setKeysFromBot] = useState(false)

  const ready = name.trim() && questions && questions.length > 0
  const kind: SectionKind = subject === 'math' ? 'math' : 'reading'

  async function handleSave() {
    if (!ready || !questions) return
    setSaving(true)
    setResult(null)
    setSavedLabel(null)
    setKeysFromBot(false)
    const label = name.trim()
    const mins = Number(minutes)
    try {
      const res = await fetch('/api/admin/test-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          testLabel: label,
          subject,
          scored: false,
          placement: 'course_task',
          sections: ['exams'],
          access: 'free',
          courseGroups: groups,
          recommendedMinutes: mins > 0 ? mins : null,
          // Saved as a draft: check it with "Check it now", then Publish.
          published: false,
        }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) {
        setResult({ ok: false, message: d.error ?? 'Sozlamani saqlab bo‘lmadi.' })
        setSaving(false)
        return
      }
    } catch {
      setResult({ ok: false, message: "Server bilan bog'lanib bo'lmadi." })
      setSaving(false)
      return
    }
    const r = await saveModule({ kind, questions, testLabel: label })
    const base = r.ok
      ? `"${label}" vazifasi saqlandi — ${questions.length} ta savol${groups.length ? `, guruh: ${groups.map((g) => groupBySlug(g)?.title ?? g).join(' + ')}` : ''}. Hozircha DRAFT.`
      : ''
    if (!r.ok) {
      setResult(r)
    } else if (botTest && subject === 'math') {
      // The answers come from the bot's test: nothing to type in.
      const applied = await applyBotKeys(label, botTest.code)
      if (applied.ok) {
        setKeysFromBot(true)
        setResult({ ok: true, message: `${base} ${applied.message}` })
      } else {
        setResult({ ok: false, message: `${base} Lekin bot kaliti qo'llanmadi: ${applied.message} Javoblarni qo'lda kiriting.` })
      }
      setSavedLabel(label)
    } else {
      setResult({ ok: true, message: base })
      setSavedLabel(label)
    }
    setSaving(false)
  }

  return (
    <div>
      <NewMockGuard lists={[questions]} saved={!!savedLabel} />
      <div className="mb-4 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-[12.5px] leading-relaxed text-sky-900">
        <b>Vazifa</b> — savollar soni istalgancha (44 bo&apos;lishi shart emas). Ball (800/1600) hisoblanmaydi, faqat to&apos;g&apos;ri/xato ko&apos;rsatiladi.
        Vaqt cheklanmaydi: o&apos;quvchida taymer <b>yuqoriga</b> sanab, nechi daqiqa ketganini ko&apos;rsatib turadi.
      </div>

      <MockNameField
        value={name}
        onChange={setName}
        right={
          subject === 'math' ? (
            <BotTestPicker
              onPick={(bt) => {
                setBotTest(bt)
                if (!name.trim() && bt.name) setName(bt.name)
              }}
            />
          ) : undefined
        }
      />
      {botTest && subject === 'math' && (
        <div className="-mt-2 mb-4 flex items-center gap-2 rounded-lg bg-green-mist px-3 py-2 text-[12.5px] text-green-deep font-bold">
          Javoblar botdagi &quot;{botTest.name ?? botTest.code}&quot; testidan olinadi ({botTest.questionCount} ta) — qo&apos;lda kiritish shart emas.
          <button onClick={() => setBotTest(null)} className="ml-auto underline font-semibold">bekor qilish</button>
        </div>
      )}

      <div className="mb-4 grid gap-4 sm:grid-cols-2">
        <div>
          <div className="mb-1.5 text-[12px] font-bold text-ink-soft">Fan</div>
          <div className="flex gap-2">
            {(
              [
                ['math', 'Math'],
                ['english', 'English (R&W)'],
              ] as const
            ).map(([v, l]) => (
              <button
                key={v}
                type="button"
                onClick={() => setSubject(v)}
                className={`flex-1 rounded-lg border px-3 py-2 text-[12.5px] font-semibold transition-colors ${
                  subject === v ? 'border-ink bg-ink text-white' : 'border-line text-ink-soft hover:border-green'
                }`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="mb-1.5 block text-[12px] font-bold text-ink-soft">Tavsiya etilgan vaqt (daqiqa, ixtiyoriy)</label>
          <input
            value={minutes}
            onChange={(e) => setMinutes(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
            inputMode="numeric"
            placeholder="Masalan: 50"
            className="w-full rounded-[9px] border border-line px-3 py-2 text-[13.5px] focus:border-green focus:outline-none"
          />
          <p className="mt-1 text-[11px] text-ink-faint">O&apos;quvchi boshlaganda bir marta &quot;Tavsiya etilgan vaqt: 50 daqiqa&quot; deb ko&apos;rsatiladi. Majburiy emas.</p>
        </div>
      </div>

      <div className="mb-4">
        <div className="mb-1.5 text-[12px] font-bold text-ink-soft">Qaysi guruh(lar)ga beriladi (bir nechtasini tanlash mumkin)</div>
        <div className="flex flex-wrap gap-2">
          {activeCourseGroups().map((g) => {
            const on = groups.includes(g.slug)
            return (
              <button
                key={g.slug}
                type="button"
                onClick={() => setGroups((cur) => (on ? cur.filter((x) => x !== g.slug) : [...cur, g.slug]))}
                aria-pressed={on}
                className={`rounded-lg border px-3 py-1.5 text-[12px] font-bold transition-colors ${
                  on ? 'border-sky-600 bg-sky-600 text-white' : 'border-line text-ink-soft hover:border-sky-400'
                }`}
              >
                {on ? '✓ ' : ''}
                {g.title}
              </button>
            )
          })}
        </div>
        <p className="mt-1 text-[11px] text-ink-faint">Hech biri tanlanmasa, vazifa hech kimga ko&apos;rinmaydi — keyin Guruhlar bo&apos;limidan berasiz.</p>
      </div>

      <div className="mb-4">
        <ModuleImportCard
          key={botTest?.code ?? 'any'}
          title={
            botTest && subject === 'math'
              ? `Math savollari — ${botTest.questionCount} ta (botdagi testga mos, JSON)`
              : `${subject === 'math' ? 'Math' : 'English'} savollari — istalgancha sonda (JSON)`
          }
          expectedCount={botTest && subject === 'math' ? botTest.questionCount : null}
          onChange={setQuestions}
        />
      </div>

      <button
        onClick={handleSave}
        disabled={!ready || saving}
        className="flex w-full items-center justify-center gap-2 rounded-[10px] bg-[linear-gradient(135deg,var(--green-deep),var(--green)_65%,var(--green-bright))] py-3 text-[14px] font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
      >
        {saving ? <Loader2 size={16} className="animate-spin" /> : <UploadCloud size={16} />}
        {saving ? 'Saqlanmoqda...' : 'Vazifani saqlash'}
      </button>
      <ResultBanner result={result} />
      {savedLabel && !keysFromBot && <PostSaveAnswerEntry testLabel={savedLabel} targets={[{ kind, label: `${subject === 'math' ? 'Math' : 'English'} (barcha savollar)` }]} />}
    </div>
  )
}

/* ------------------------------ Edit test browser --------------------------- */

type ModuleTarget = { kind: SectionKind; moduleNumber?: 1 | 2; moduleLevel?: 'easy' | 'hard'; label: string }

/** The boxes of an adaptive mock: per section Module 1, Module 2 easy, Module 2 hard. */
function adaptiveTargets(subject: 'full' | 'math' | 'english'): ModuleTarget[] {
  const kinds: SectionKind[] = subject === 'full' ? ['reading', 'math'] : [subject === 'math' ? 'math' : 'reading']
  return kinds.flatMap((kind): ModuleTarget[] => {
    const n = kind === 'math' ? 'Math' : 'Eng'
    return [
      { kind, moduleNumber: 1, label: `${n} 1-Modul` },
      { kind, moduleNumber: 2, moduleLevel: 'easy', label: `${n} 2-Modul (easy)` },
      { kind, moduleNumber: 2, moduleLevel: 'hard', label: `${n} 2-Modul (hard)` },
    ]
  })
}

function modulesFor(test: MockTestSummary): ModuleTarget[] {
  if (test.adaptive) return adaptiveTargets(test.subject)
  // A task / unscored practice set is one flat list of any length (no modules).
  if (test.subject !== 'full' && (test.placement === 'course_task' || !test.scored)) {
    return [{ kind: test.subject === 'math' ? 'math' : 'reading', label: 'Vazifa savollari (istalgancha)' }]
  }
  if (test.subject === 'full') {
    return [
      { kind: 'reading', moduleNumber: 1, label: 'Eng 1-Modul' },
      { kind: 'reading', moduleNumber: 2, label: 'Eng 2-Modul' },
      { kind: 'math', moduleNumber: 1, label: 'Math 1-Modul' },
      { kind: 'math', moduleNumber: 2, label: 'Math 2-Modul' },
    ]
  }
  if (test.subject === 'math') {
    return test.mathLayout === 'sequential'
      ? [{ kind: 'math', label: 'Math (44 ta, ketma-ket)' }]
      : [
          { kind: 'math', moduleNumber: 1, label: 'Math 1-Modul' },
          { kind: 'math', moduleNumber: 2, label: 'Math 2-Modul' },
        ]
  }
  return [
    { kind: 'reading', moduleNumber: 1, label: 'Eng 1-Modul' },
    { kind: 'reading', moduleNumber: 2, label: 'Eng 2-Modul' },
  ]
}

type LoadedModule = {
  target: ModuleTarget
  initialRaw: string
  /** Normalised JSON of the questions as loaded — a module is saved only if it differs. */
  baseline: string
  /** Database ids of those questions, in order — edits are written in place, row by row. */
  ids: string[]
}

/** One module of a mock as the editor shows it: questions without id / module number (and their ids aside). */
async function fetchModuleForEdit(label: string, t: ModuleTarget): Promise<{ list: Question[]; ids: string[] }> {
  const params = new URLSearchParams({ testLabel: label, kind: t.kind })
  if (t.moduleNumber) params.set('module', String(t.moduleNumber))
  if (t.moduleLevel) params.set('level', t.moduleLevel)
  const d = await fetch(`/api/admin/questions?${params.toString()}`, { cache: 'no-store' }).then((r) => r.json())
  const rows = (d.questions ?? []) as (Question & { id: string; moduleNumber?: number })[]
  return {
    ids: rows.map((q) => q.id),
    list: rows.map((q) => {
      // The JSON editor never carries answer keys: they are owned by the answer sheet below, so an old
      // copy of them in this text can never overwrite what was saved there.
      const { id: _id, moduleNumber: _mn, moduleLevel: _ml, correct: _c, correctValue: _cv, ...rest } = q
      return rest
    }),
  }
}

const imagesOf = (q: Question | undefined) => JSON.stringify([q?.image ?? null, ...(q?.choices ?? []).map((c) => c.image ?? null)])

/** Full-screen editor: every module of the test on one page (like adding a new test),
 *  one save button for the questions, and the answer sheet underneath. */
function TestEditorModal({ test, onClose, onChanged }: { test: MockTestSummary; onClose: () => void; onChanged: () => void }) {
  const targets = useMemo(() => modulesFor(test), [test])
  const [modules, setModules] = useState<LoadedModule[] | null>(null)
  const [current, setCurrent] = useState<Record<string, Question[] | null>>({})
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [answersKey, setAnswersKey] = useState(0)
  const keyOf = (t: ModuleTarget) => `${t.kind}-${t.moduleNumber ?? 'seq'}${t.moduleLevel ?? ''}`

  useEffect(() => {
    let off = false
    Promise.all(
      targets.map(async (t): Promise<LoadedModule> => {
        const { list, ids } = await fetchModuleForEdit(test.label, t)
        return { target: t, initialRaw: list.length ? JSON.stringify(list, null, 2) : '', baseline: JSON.stringify(list), ids }
      }),
    )
      .then((m) => !off && setModules(m))
      .catch(() => !off && setModules([]))
    return () => {
      off = true
    }
  }, [test.label, targets])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && requestClose()
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose])

  const changed = (modules ?? []).filter((m) => {
    const c = current[keyOf(m.target)]
    return c && JSON.stringify(c) !== m.baseline
  })
  // What exactly is waiting to be saved: questions (and how many of them changed a picture).
  let pendingQs = 0
  let pendingPics = 0
  for (const m of changed) {
    const cur = current[keyOf(m.target)]!
    const base = JSON.parse(m.baseline) as Question[]
    if (cur.length !== m.ids.length) {
      pendingQs += cur.length
      continue
    }
    cur.forEach((q, i) => {
      if (JSON.stringify(q) === JSON.stringify(base[i])) return
      pendingQs++
      if (imagesOf(q) !== imagesOf(base[i])) pendingPics++
    })
  }
  const pendingLabel = `Savollar: ${pendingQs} ta savol o'zgargan${pendingPics ? ` (${pendingPics} tasida rasm)` : ''}, hali saqlanmagan`
  useUnsavedChanges('editor-questions', pendingQs, pendingLabel)
  const requestClose = () => {
    if (confirmDiscard()) onClose()
  }

  async function saveQuestions() {
    if (changed.length === 0) return
    setSaving(true)
    setResult(null)
    try {
      // 1) Did someone change these modules after this window was opened (e.g. sizes / layout in "Check it now")?
      const fresh = await Promise.all(changed.map((m) => fetchModuleForEdit(test.label, m.target)))
      const stale = changed.filter((m, i) => JSON.stringify(fresh[i].list) !== m.baseline)
      if (
        stale.length > 0 &&
        !window.confirm(
          `${stale.map((m) => m.target.label).join(', ')} — siz bu oynani ochganingizdan keyin boshqa joyda (masalan «Check it now»da) o'zgartirilgan.\n\n` +
            `Saqlasangiz, o'sha yangi o'zgarishlar shu oynadagi eski matn bilan almashtiriladi.\n\n` +
            `«Bekor qilish» → oynani yopib qayta oching (yangi holat yuklanadi). «OK» → baribir saqlash.`,
        )
      ) {
        setSaving(false)
        return
      }

      const notes: string[] = []
      let failed: string | null = null
      for (let k = 0; k < changed.length && !failed; k++) {
        const m = changed[k]
        const cur = current[keyOf(m.target)]!
        const base = JSON.parse(m.baseline) as Question[]
        if (cur.length === m.ids.length) {
          // 2) Same number of questions: update the changed ones in place (ids, results and stats stay linked).
          const idx = cur.map((q, i) => i).filter((i) => JSON.stringify(cur[i]) !== JSON.stringify(base[i]))
          let pics = 0
          for (const i of idx) {
            const res = await fetch(`/api/admin/questions/${encodeURIComponent(m.ids[i])}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ question: cur[i] }),
            })
            const d = await res.json().catch(() => ({}))
            if (!res.ok) {
              failed = `${m.target.label}, ${i + 1}-savol: ${d.error ?? 'saqlab bo‘lmadi.'}`
              break
            }
            if (imagesOf(cur[i]) !== imagesOf(base[i])) pics++
          }
          if (!failed) {
            notes.push(
              `${m.target.label}: ${idx.length} ta savol yangilandi (${idx.map((i) => i + 1).join(', ')}-savollar)${pics ? `, ${pics} tasida rasm o'zgardi` : ''}`,
            )
          }
        } else {
          // 3) The number of questions changed: the module is rewritten as a whole.
          if (
            !window.confirm(
              `${m.target.label}: savollar soni ${m.ids.length} → ${cur.length} ga o'zgardi. Modul butunlay qayta yoziladi (oldingi natijalar statistikasining shu savollar bilan bog'lanishi uziladi). Davom etilsinmi?`,
            )
          ) {
            failed = 'Bekor qilindi.'
            break
          }
          const r = await saveModule({ kind: m.target.kind, questions: cur, testLabel: test.label, moduleNumber: m.target.moduleNumber, moduleLevel: m.target.moduleLevel })
          if (!r.ok) failed = `${m.target.label}: ${r.message}`
          else notes.push(`${m.target.label}: modul qayta yozildi — ${r.message}`)
        }
      }

      // 4) Whatever was written is the new starting point (fresh ids for rewritten modules).
      const after = await Promise.all((modules ?? []).map((m) => (changed.includes(m) ? fetchModuleForEdit(test.label, m.target) : null)))
      setModules((prev) =>
        (prev ?? []).map((m, i) => {
          const a = after[i]
          return a ? { ...m, baseline: JSON.stringify(a.list), ids: a.ids } : m
        }),
      )
      const total = `Jami saqlandi: ${pendingQs} ta savol${pendingPics ? ` (${pendingPics} tasida rasm o'zgargan)` : ''}`
      setResult(
        failed
          ? { ok: false, message: [...notes, failed].join(' · ') }
          : { ok: true, message: `${total}. ${notes.join(' · ')}. Javoblar alohida saqlanadi — pastdagi jadvalda.` },
      )
      setAnswersKey((k) => k + 1)
      onChanged()
    } catch {
      setResult({ ok: false, message: "Server bilan bog'lanib bo'lmadi." })
    }
    setSaving(false)
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/45 px-3 py-5 sm:px-6">
      <div className="mx-auto w-full max-w-5xl rounded-3xl bg-white p-5 shadow-2xl sm:p-6">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-extrabold uppercase tracking-wide text-ink-faint">Testni tahrirlash</div>
            <h2 className="truncate text-[19px] font-extrabold text-ink">{test.label}</h2>
            <BotCodeChips codes={test.botCodes} subject={test.subject} />
          </div>
          <button
            onClick={requestClose}
            aria-label="Yopish"
            className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-line text-ink-soft hover:border-green"
          >
            <X size={16} />
          </button>
        </div>

        <PublishActions testLabel={test.label} onChange={onChanged} />

        {modules === null ? (
          <div className="flex items-center gap-2 py-6 text-[13px] text-ink-faint">
            <Loader2 size={15} className="animate-spin" /> Barcha modullar yuklanmoqda...
          </div>
        ) : (
          <>
            <div className="mb-2 text-[12.5px] font-bold text-ink-soft">Savollar (JSON) — tahrirlab, pastdagi tugmani bosing</div>
            <div className="mb-4 grid gap-3 sm:grid-cols-2">
              {modules.map((m) => (
                <ModuleImportCard
                  key={`${test.label}-${keyOf(m.target)}`}
                  title={`${m.target.label} — joriy savollar`}
                  expectedCount={test.placement === 'course_task' || !test.scored ? null : m.target.kind === 'math' ? (m.target.moduleNumber ? 22 : 44) : 27}
                  initialRaw={m.initialRaw}
                  onChange={(q) => setCurrent((c) => ({ ...c, [keyOf(m.target)]: q }))}
                />
              ))}
            </div>
            <button
              onClick={saveQuestions}
              disabled={changed.length === 0 || saving}
              className="flex w-full items-center justify-center gap-2 rounded-[10px] bg-[linear-gradient(135deg,var(--green-deep),var(--green)_65%,var(--green-bright))] py-3 text-[14px] font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? <Loader2 size={16} className="animate-spin" /> : <UploadCloud size={16} />}
              {saving
                ? 'Saqlanmoqda...'
                : changed.length
                  ? `Saqlash — ${pendingQs} ta savol${pendingPics ? `, ${pendingPics} tasida rasm` : ''} (${changed.length} ta modul)`
                  : "O'zgarish yo'q"}
            </button>
            <div className={`mt-1.5 text-[12px] font-bold ${changed.length ? 'text-amber-600' : 'text-ink-faint'}`} aria-live="polite">
              {changed.length
                ? `Saqlanmagan: ${pendingQs} ta savol o'zgargan${pendingPics ? `, shundan ${pendingPics} tasida rasm` : ''}`
                : "Savollarda saqlanmagan o'zgarish yo'q"}
            </div>
            <ResultBanner result={result} />
            <p className="mt-2 text-[11.5px] leading-relaxed text-ink-faint">
              Bu tugma faqat siz shu yerda JSON&apos;da o&apos;zgartirgan savollarni yozadi. «Check it now»da qilingan joylashuv / rasm o&apos;lchami
              o&apos;zgarishlari o&apos;sha yerning o&apos;zida saqlanadi; ularni bu oyna qayta yozib yubormasligi uchun saqlashdan oldin tekshiriladi.
            </p>

            <div className="mt-6 border-t border-line pt-4 pb-4">
              <div className="mb-1 text-[13px] font-bold text-ink-soft">To&apos;g&apos;ri javoblar</div>
              <p className="mb-3 text-[12px] text-ink-faint">
                Hamma modullar pastma-past — javoblarni belgilab, eng pastdagi tugmani bosing, hammasi bir martada saqlanadi.
              </p>
              <PostSaveAnswerEntry key={`${test.label}-${answersKey}`} testLabel={test.label} targets={targets} />
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/** The code(s) a mock has in the Telegram bot, as small blue chips (click = copy). */
function BotCodeChips({ codes, subject }: { codes?: string[]; subject?: string }) {
  if (!codes || codes.length === 0) {
    if (subject === 'english') return null
    return <span className="mt-1 inline-block rounded-full bg-slate-100 px-2 py-px text-[10.5px] font-extrabold text-slate-500">botda yo&apos;q</span>
  }
  return (
    <span className="mt-1 inline-flex flex-wrap items-center gap-1">
      {codes.map((c) => (
        <button
          key={c}
          type="button"
          title="Telegram botdagi kodi (bosib nusxalash)"
          onClick={(e) => {
            e.stopPropagation()
            navigator.clipboard?.writeText(c).catch(() => {})
          }}
          className="rounded-full bg-sky-100 px-2 py-px font-mono text-[11px] font-extrabold text-sky-800 hover:bg-sky-200"
        >
          bot kodi: {c}
        </button>
      ))}
    </span>
  )
}

function EditTestBrowser() {
  const [tests, setTests] = useState<MockTestSummary[]>([])
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<MockTestSummary | null>(null)

  function refreshTests() {
    fetch('/api/tests?all=1')
      .then((r) => r.json())
      .then((d) => setTests(d.tests ?? []))
      .catch(() => {})
  }

  useEffect(refreshTests, [])

  const filtered = useMemo(
    () => {
      const q = query.trim().toLowerCase().replace(/^#/, '')
      return tests.filter((t) => t.label.toLowerCase().includes(q) || (t.botCodes ?? []).some((c) => c === q))
    },
    [tests, query],
  )

  return (
    <div>
      <div className="relative mb-4">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Mock nomi yoki bot kodi bo'yicha qidirish..."
          className="w-full pl-9 pr-3 py-2.5 rounded-[9px] border border-line text-[13.5px] focus:outline-none focus:border-green"
        />
      </div>

      {filtered.length === 0 ? (
        <p className="text-[13px] text-ink-faint">Hozircha hech qanday mock topilmadi.</p>
      ) : (
        <div className="space-y-2 mb-5">
          {filtered.map((t) => (
            <div key={t.label} className="flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
              <div className="min-w-0 text-left">
                <div className="flex items-center gap-2 text-[13.5px] font-bold">
                  <span className="truncate">{t.label}</span>
                  {t.published === false && (
                    <span className="rounded-full bg-amber-400 px-1.5 py-px text-[9.5px] font-extrabold tracking-wide text-amber-950">
                      DRAFT
                    </span>
                  )}
                </div>
                <div className="text-[11.5px] text-ink-faint">
                  {t.placement === 'course_task'
                    ? `Vazifa · ${t.subject === 'math' ? t.mathCount : t.readingCount} ta savol${t.courseGroups?.length ? ` · ${t.courseGroups.join(' + ')}` : ''}`
                    : t.subject === 'full'
                    ? `R&W ${t.readingCount} · Math ${t.mathCount}`
                    : t.subject === 'math'
                      ? `Math ${t.mathCount} ta (${t.mathLayout === 'sequential' ? 'ketma-ket' : '2 modulli'})`
                      : `R&W ${t.readingCount} ta`}
                </div>
                <BotCodeChips codes={t.botCodes} subject={t.subject} />
              </div>
              <button
                onClick={() => setEditing(t)}
                className="flex shrink-0 items-center gap-1.5 rounded-xl border border-green bg-green-mist px-3.5 py-2 text-[12.5px] font-bold text-green-deep transition-colors hover:bg-white"
              >
                <Pencil size={14} /> Tahrirlash
              </button>
            </div>
          ))}
        </div>
      )}

      {editing && <TestEditorModal key={editing.label} test={editing} onClose={() => setEditing(null)} onChanged={refreshTests} />}

      <QuestionIdLookup />
    </div>
  )
}

/** "savol ID raqami bo'yicha qidirish" — paste a question's own database id
 *  (never typed in by hand when creating; only useful once you already have
 *  one, e.g. to fix a single typo without re-pasting a whole module). */
function QuestionIdLookup() {
  const [id, setId] = useState('')
  const [loading, setLoading] = useState(false)
  const [notFound, setNotFound] = useState<string | null>(null)
  const [question, setQuestion] = useState<(Question & { id: string; kind: SectionKind }) | null>(null)
  const [raw, setRaw] = useState('')
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)

  async function handleLookup() {
    if (!id.trim()) return
    setLoading(true)
    setNotFound(null)
    setQuestion(null)
    setResult(null)
    try {
      const res = await fetch(`/api/admin/questions/${encodeURIComponent(id.trim())}`)
      const data = await res.json()
      if (!res.ok) {
        setNotFound(data.error ?? 'Topilmadi.')
      } else {
        setQuestion(data.question)
        setRaw(JSON.stringify(data.question, null, 2))
      }
    } catch {
      setNotFound("Server bilan bog'lanib bo'lmadi.")
    } finally {
      setLoading(false)
    }
  }

  async function handleSave() {
    if (!question) return
    let parsedQ: Question
    try {
      parsedQ = JSON.parse(raw)
    } catch (e) {
      setResult({ ok: false, message: `JSON xato: ${e instanceof Error ? e.message : 'nomaʻlum'}` })
      return
    }
    const errors = validateQuestions([parsedQ])
    if (errors.length > 0) {
      setResult({ ok: false, message: errors[0].message })
      return
    }
    setSaving(true)
    setResult(null)
    try {
      const res = await fetch(`/api/admin/questions/${encodeURIComponent(question.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: parsedQ }),
      })
      const data = await res.json()
      const rescoreSuffix =
        res.ok && typeof data.rescored === 'number' && data.rescored > 0
          ? ` ${data.rescored} ta oldingi natija qayta hisoblandi${typeof data.notified === 'number' && data.notified > 0 ? `, ${data.notified} ta o‘quvchiga xabar yuborildi` : ''}.`
          : ''
      setResult(
        res.ok
          ? { ok: true, message: `Savol yangilandi.${rescoreSuffix}` }
          : { ok: false, message: data.error },
      )
    } catch {
      setResult({ ok: false, message: "Server bilan bog'lanib bo'lmadi." })
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!question) return
    setSaving(true)
    setResult(null)
    try {
      const res = await fetch(`/api/admin/questions/${encodeURIComponent(question.id)}`, { method: 'DELETE' })
      const data = await res.json()
      if (res.ok) {
        setQuestion(null)
        setRaw('')
        setId('')
        setResult({ ok: true, message: "Savol o'chirildi." })
      } else {
        setResult({ ok: false, message: data.error })
      }
    } catch {
      setResult({ ok: false, message: "Server bilan bog'lanib bo'lmadi." })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="border-t border-line pt-4 mt-2">
      <h3 className="text-[13.5px] font-bold mb-2 flex items-center gap-2">
        <Search size={15} className="text-green-deep" /> Savol ID raqami bo&apos;yicha qidirish
      </h3>
      <p className="text-[12px] text-ink-faint mb-2.5">
        Bitta savolda xatolik bo&apos;lsa, butun modulni qayta joylashtirmasdan shu savolning ID&apos;sini
        qidirib, faqat o&apos;shani tuzatishingiz mumkin.
      </p>
      <div className="flex gap-2 mb-3">
        <input
          value={id}
          onChange={(e) => setId(e.target.value)}
          placeholder="Savol ID (uuid)"
          className="flex-1 font-mono px-3 py-2.5 rounded-[9px] border border-line text-[12.5px] focus:outline-none focus:border-green"
        />
        <button
          onClick={handleLookup}
          disabled={!id.trim() || loading}
          className="px-4 py-2.5 rounded-[9px] font-bold text-[12.5px] border border-line hover:border-green disabled:opacity-40 flex items-center gap-1.5"
        >
          {loading ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} Qidirish
        </button>
      </div>

      {notFound && (
        <div className="flex items-start gap-1.5 text-[12.5px] text-red-600 mb-2">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" /> {notFound}
        </div>
      )}

      {question && (
        <div>
          <div className="text-[11.5px] text-ink-faint mb-1.5">
            {question.kind === 'math' ? 'Math' : 'Reading & Writing'} savoli — kerakli maydonlarni tahrirlang:
          </div>
          <textarea
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            rows={10}
            className="w-full font-mono text-[12px] px-3.5 py-3 rounded-[10px] border border-line bg-bg focus:outline-none focus:border-green resize-y"
          />
          <ChoiceImagesEditor raw={raw} setRaw={setRaw} />
          <div className="flex gap-2 mt-3">
            <button
              onClick={handleSave}
              disabled={saving}
              className="flex-1 py-2.5 rounded-[10px] font-bold text-[13px] text-white flex items-center justify-center gap-2 disabled:opacity-40 bg-[linear-gradient(135deg,var(--green-deep),var(--green)_65%,var(--green-bright))]"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} Saqlash
            </button>
            <button
              onClick={handleDelete}
              disabled={saving}
              className="px-4 py-2.5 rounded-[10px] font-bold text-[13px] border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-40 flex items-center gap-1.5"
            >
              <Trash2 size={14} /> O&apos;chirish
            </button>
          </div>
          <ResultBanner result={result} />
        </div>
      )}
    </div>
  )
}

/** Under the JSON of one question: upload / remove the pictures of its answer options (writes them into the JSON). */
function ChoiceImagesEditor({ raw, setRaw }: { raw: string; setRaw: (s: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  let q: Question | null = null
  try {
    q = JSON.parse(raw) as Question
  } catch {
    q = null
  }
  if (!q || (q.type ?? 'mcq') !== 'mcq' || !Array.isArray(q.choices) || q.choices.length === 0) return null
  const cur: Question = q

  const urls: Record<string, string | undefined> = {}
  cur.choices!.forEach((c) => (urls[c.id] = c.image))

  function setImage(id: string, url: string | undefined) {
    const next = { ...cur, choices: cur.choices!.map((c) => (c.id === id ? { ...c, image: url } : c)) }
    setRaw(JSON.stringify(next, null, 2))
  }

  async function upload(id: string, file: File) {
    setBusy(id)
    setError(null)
    try {
      setImage(id, await uploadQuestionImage(file))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Yuklashda xatolik yuz berdi.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div>
      <ChoiceImageRow ids={cur.choices!.map((c) => c.id)} urls={urls} busyId={busy} onFile={upload} onClear={(id) => setImage(id, undefined)} />
      {error && (
        <div className="flex items-start gap-1.5 text-[12px] text-red-600 mt-2">
          <AlertTriangle size={12} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}
    </div>
  )
}

/* --------------------------- General skill-bank import ---------------------- */
/* Secondary, collapsed section: adds questions to the shared skill bank      */
/* (no test_label) that feeds the skill-drill exercises. */
/* Kept from the previous admin panel — LaTeX/table import still work here.  */

function SkillBankImport() {
  const [kind, setKind] = useState<SectionKind>('math')
  const [raw, setRaw] = useState('')
  const [latexRaw, setLatexRaw] = useState('')
  const [latexWarnings, setLatexWarnings] = useState<LatexImportWarning[]>([])
  const [tableRaw, setTableRaw] = useState('')
  const [tableWarnings, setTableWarnings] = useState<TableImportWarning[]>([])
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)

  const parsed = useMemo(() => {
    if (!raw.trim()) return { data: null as Question[] | null, error: null as string | null }
    try {
      return { data: JSON.parse(raw) as Question[], error: null }
    } catch (e) {
      return { data: null, error: e instanceof Error ? e.message : 'JSON xato' }
    }
  }, [raw])
  const errors = useMemo(() => (parsed.data ? validateQuestions(parsed.data) : []), [parsed.data])
  const isValid = !parsed.error && parsed.data !== null && errors.length === 0

  function handleConvertLatex() {
    if (!latexRaw.trim()) return
    const result = parseLatexQuestions(latexRaw)
    setRaw(JSON.stringify(result.questions, null, 2))
    setLatexWarnings(result.warnings)
  }

  function handleConvertTable() {
    if (!tableRaw.trim()) return
    const result = parseTableQuestions(tableRaw)
    setRaw(JSON.stringify(result.questions, null, 2))
    setTableWarnings(result.warnings)
  }

  function downloadTemplate() {
    const blob = new Blob([TABLE_TEMPLATE_CSV], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'savollar-namuna.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  async function handleSave() {
    if (!isValid || !parsed.data) return
    setSaving(true)
    setResult(null)
    const res = await saveModule({ kind, questions: parsed.data, testLabel: '', replace: false })
    setResult(res)
    if (res.ok) setRaw('')
    setSaving(false)
  }

  return (
    <div>
      <p className="text-[12.5px] text-ink-faint mb-3 leading-relaxed">
        Bu yerga qo&apos;shilgan savollar hech qanday mockka bog&apos;lanmaydi — ular umumiy savol
        bankiga tushadi va ko&apos;nikma mashqlarini (skill drills) boyitadi.
      </p>
      <div className="mb-3">
        <div className="text-[12px] font-bold text-ink-soft mb-2">Fan</div>
        <div className="flex gap-2">
          {(['math', 'reading'] as const).map((k) => (
            <button
              key={k}
              onClick={() => setKind(k)}
              className={`px-3.5 py-2 rounded-lg text-[13px] font-semibold border transition-colors ${
                kind === k ? 'bg-ink text-white border-ink' : 'border-line text-ink-soft hover:border-green'
              }`}
            >
              {k === 'math' ? 'Math' : 'Reading & Writing'}
            </button>
          ))}
        </div>
      </div>

      <details className="mb-3 border border-line rounded-xl p-3.5">
        <summary className="text-[12.5px] font-bold cursor-pointer">LaTeX&apos;dan (Prism) import</summary>
        <textarea
          value={latexRaw}
          onChange={(e) => setLatexRaw(e.target.value)}
          rows={6}
          placeholder={'\\begin{question}{id}\\n...\\choices{a}{b}{c}{d}\\end{question}'}
          className="w-full font-mono text-[12px] px-3 py-2.5 mt-2 rounded-lg border border-line bg-bg focus:outline-none focus:border-green resize-y"
        />
        <button
          onClick={handleConvertLatex}
          disabled={!latexRaw.trim()}
          className="mt-2 text-[12.5px] font-bold text-green-deep bg-green-mist px-3 py-1.5 rounded-lg disabled:opacity-40"
        >
          JSON&apos;ga aylantirish
        </button>
        {latexWarnings.length > 0 && (
          <div className="mt-2 space-y-1">
            {latexWarnings.slice(0, 5).map((w, i) => (
              <div key={i} className="flex items-start gap-1.5 text-[11.5px] text-amber-600">
                <AlertTriangle size={11} className="mt-0.5 shrink-0" /> {w.message}
              </div>
            ))}
          </div>
        )}
      </details>

      <details className="mb-4 border border-line rounded-xl p-3.5">
        <summary className="text-[12.5px] font-bold cursor-pointer flex items-center justify-between">
          <span>Jadval (Excel/CSV) orqali import</span>
        </summary>
        <button
          onClick={downloadTemplate}
          className="text-[11.5px] font-bold text-green-deep bg-green-mist px-2.5 py-1 rounded-lg mt-2"
        >
          Namuna (.csv) yuklab olish
        </button>
        <textarea
          value={tableRaw}
          onChange={(e) => setTableRaw(e.target.value)}
          rows={6}
          placeholder={"raqam\tturi\tsavol\tA\tB\tC\tD\tto'g'ri_javob"}
          className="w-full font-mono text-[12px] px-3 py-2.5 mt-2 rounded-lg border border-line bg-bg focus:outline-none focus:border-green resize-y"
        />
        <button
          onClick={handleConvertTable}
          disabled={!tableRaw.trim()}
          className="mt-2 text-[12.5px] font-bold text-green-deep bg-green-mist px-3 py-1.5 rounded-lg disabled:opacity-40"
        >
          JSON&apos;ga aylantirish
        </button>
        {tableWarnings.length > 0 && (
          <div className="mt-2 space-y-1">
            {tableWarnings.slice(0, 5).map((w, i) => (
              <div key={i} className="flex items-start gap-1.5 text-[11.5px] text-amber-600">
                <AlertTriangle size={11} className="mt-0.5 shrink-0" /> {w.message}
              </div>
            ))}
          </div>
        )}
      </details>

      <textarea
        value={raw}
        onChange={(e) => setRaw(e.target.value)}
        rows={10}
        placeholder='[{ "prompt": "...", "choices": [...], "correct": "A" }, ...]'
        className="w-full font-mono text-[12.5px] px-3.5 py-3 rounded-[10px] border border-line bg-bg focus:outline-none focus:border-green resize-y"
      />
      {raw.trim() && (
        <div className="mt-2">
          {isValid && parsed.data ? (
            <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-green-deep">
              <CheckCircle2 size={14} /> {parsed.data.length} ta savol to&apos;g&apos;ri formatda
            </div>
          ) : (
            <div className="space-y-1">
              {(parsed.error ? [{ message: `JSON xato: ${parsed.error}` }] : errors.slice(0, 5)).map((e, i) => (
                <div key={i} className="flex items-start gap-1.5 text-[12px] text-red-600">
                  <AlertTriangle size={12} className="mt-0.5 shrink-0" /> {e.message}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      <button
        onClick={handleSave}
        disabled={!isValid || saving}
        className="w-full mt-3 py-2.5 rounded-[10px] font-bold text-[13px] text-white flex items-center justify-center gap-2 disabled:opacity-40 bg-[linear-gradient(135deg,var(--green-deep),var(--green)_65%,var(--green-bright))]"
      >
        {saving ? <Loader2 size={15} className="animate-spin" /> : <UploadCloud size={15} />}
        {saving ? 'Saqlanmoqda...' : 'Savol bankiga qoʻshish'}
      </button>
      <ResultBanner result={result} />
    </div>
  )
}

/* ------------------------------------ page ---------------------------------- */

type Tab = 'builder' | 'monitor' | 'vocab' | 'banners' | 'mocks' | 'new' | 'task' | 'groups' | 'pupils' | 'botsync' | 'edit' | 'bank' | 'stats' | 'users' | 'admins' | 'support' | 'notify' | 'reports'
type NewMockType = 'full' | 'math' | 'english' | 'adaptive' | null

/** Left menu of the admin panel, grouped like other admin dashboards: content · people · analytics · settings. */
const ADMIN_NAV: { title: string; items: { key: Tab; label: string; desc: string; icon: React.ComponentType<{ size?: number }> }[] }[] = [
  {
    title: 'Kontent',
    items: [
      { key: 'mocks', label: 'Mocklar', desc: "Barcha mocklar: nashr qilish, bo'limlar, guruhlar, PDF va havolalar", icon: LayoutList },
      { key: 'builder', label: 'Mock tuzish', desc: "Xatolar bazasidan savollarni sudrab mock tuzish, twinlar (sonlari o'zgargan savollar)", icon: Shuffle },
      { key: 'new', label: "Yangi mock qo'shish", desc: 'JSON / LaTeX / jadvaldan yangi mock yaratish', icon: ListChecks },
      { key: 'task', label: "Vazifa qo'shish", desc: "Guruhlarga vaqtsiz, ballsiz vazifa berish", icon: ClipboardList },
      { key: 'edit', label: 'Testni tahrirlash', desc: "Mavjud mock savollari va javoblarini o'zgartirish", icon: PenSquare },
      { key: 'bank', label: 'Savol banki', desc: "Kitob savollar bankiga savol qo'shish", icon: UploadCloud },
      { key: 'vocab', label: "Lug'atlar", desc: "Lug'at so'zlarini tahrirlash, o'chirish, yangi so'z va mocklardan topilgan so'zlar", icon: Languages },
    ],
  },
  {
    title: "O'quvchilar",
    items: [
      { key: 'groups', label: 'Guruhlar', desc: "Kurs guruhlari: berilgan mocklar va kim bajargani", icon: Users },
      { key: 'banners', label: 'Kurs bannerlari', desc: "Yangi guruh banneri qo'shish, bosh sahifa va kabinetda ko'rsatish / yashirish", icon: Megaphone },
      { key: 'users', label: 'Foydalanuvchilar', desc: "Ro'yxatdan o'tganlar, tariflar va kirish huquqlari", icon: Users },
      { key: 'support', label: 'Xabarlar', desc: "O'quvchilardan kelgan murojaatlar", icon: MessageSquare },
      { key: 'reports', label: 'Xato xabarlari', desc: "Savollardagi xatolar haqida o'quvchilar xabarlari", icon: Flag },
      { key: 'notify', label: 'Bildirishnoma', desc: "Hamma yoki guruhga xabar yuborish", icon: Bell },
    ],
  },
  {
    title: 'Tahlil',
    items: [
      { key: 'monitor', label: 'Nazorat', desc: "Guruh o'quvchilari: kim, qachon, qaysi mockni yubordi", icon: Activity },
      { key: 'pupils', label: "O'quvchilar tahlili", desc: "Telegram bot natijalari: guruhlar, mocklar, har bir o'quvchi va ko'p xato qilinadigan savollar", icon: TrendingUp },
      { key: 'stats', label: 'Statistika', desc: "Tashriflar, urinishlar va mocklar bo'yicha natijalar", icon: BarChart3 },
      { key: 'botsync', label: 'Bot ↔ Sayt', desc: "Telegram bot testlari, shubhali kalitlar va guruh holati", icon: Link2 },
    ],
  },
  {
    title: 'Sozlamalar',
    items: [{ key: 'admins', label: 'Adminlar', desc: "Admin qo'shish va olib tashlash", icon: ShieldCheck }],
  },
]

export default function AdminPage() {
  useCourseGroups()
  return (
    <div className="admin-root min-h-screen">
      <AdminGate>{({ isOwner, lock }) => <AdminPanel isOwner={isOwner} onLock={lock} />}</AdminGate>
    </div>
  )
}

function AdminPanel({ isOwner, onLock }: { isOwner: boolean; onLock: () => void }) {
  const [tab, setTab] = useState<Tab>('mocks')
  const [navOpen, setNavOpen] = useState(false)
  const [newMockType, setNewMockType] = useState<NewMockType>(null)
  // The mock editor can be opened from any section (Mocklar row, Bot ↔ Sayt…) without visiting "Testni tahrirlash".
  const [editTarget, setEditTarget] = useState<MockTestSummary | null>(null)
  const [editMsg, setEditMsg] = useState<string | null>(null)
  async function openEditorByLabel(label: string) {
    setEditMsg(null)
    try {
      const d = await fetch('/api/tests?all=1').then((r) => r.json())
      const t = ((d.tests ?? []) as MockTestSummary[]).find((x) => x.label === label)
      if (t) setEditTarget(t)
      else setEditMsg(`"${label}" mocki topilmadi.`)
    } catch {
      setEditMsg("Server bilan bog'lanib bo'lmadi.")
    }
  }
  // Reopen the section the admin was in (#mocks, #botsync …) after a reload.
  useEffect(() => {
    const h = window.location.hash.slice(1) as Tab
    if (ADMIN_NAV.some((g) => g.items.some((x) => x.key === h))) setTab(h)
  }, [])
  // Students' error reports still waiting for the admin (red badge on the tab).
  const [openReports, setOpenReports] = useState(0)
  function refreshReportCount() {
    fetch('/api/admin/reports?count=1')
      .then((r) => r.json())
      .then((d) => setOpenReports(typeof d?.open === 'number' ? d.open : 0))
      .catch(() => {})
  }
  useEffect(() => {
    refreshReportCount()
    const t = setInterval(refreshReportCount, 30_000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    document.title = openReports > 0 ? `(${openReports}) Admin panel` : 'Admin panel'
  }, [openReports])

  const current = ADMIN_NAV.flatMap((g) => g.items).find((x) => x.key === tab) ?? ADMIN_NAV[0].items[0]
  useLeaveGuard()
  const switchMock = (t: NewMockType) => {
    if (confirmDiscard()) setNewMockType(t)
  }
  const go = (k: Tab) => {
    if (k !== tab && !confirmDiscard()) return
    setTab(k)
    setNavOpen(false)
    try {
      window.history.replaceState(null, '', `#${k}`)
    } catch {}
    window.scrollTo({ top: 0 })
  }

  return (
    <div className="adm">
      <aside className={`adm-side ${navOpen ? 'adm-open' : ''}`}>
        <div className="adm-brand">
          <span className="adm-logo">
            <ShieldCheck size={18} />
          </span>
          <span>
            <b>SAT by Usmon</b>
            <small>Boshqaruv paneli</small>
          </span>
        </div>
        <nav className="adm-nav">
          {ADMIN_NAV.map((g) => (
            <div key={g.title} className="adm-group">
              <div className="adm-group-title">{g.title}</div>
              {g.items.map((it) => {
                const Icon = it.icon
                const badge = it.key === 'reports' ? openReports : 0
                return (
                  <button key={it.key} className={`adm-link ${tab === it.key ? 'adm-on' : ''}`} onClick={() => go(it.key)}>
                    <Icon size={17} />
                    <span>{it.label}</span>
                    {badge > 0 && <em>{badge > 99 ? '99+' : badge}</em>}
                  </button>
                )
              })}
            </div>
          ))}
        </nav>
        <div className="adm-side-foot">
          <span className="adm-role">{isOwner ? 'EGASI' : 'ADMIN'}</span>
          <ThemeSwitch defaultTheme="light" />
          <button type="button" onClick={onLock} title="Panelni qulflash" className="adm-iconbtn">
            <Lock size={15} />
          </button>
        </div>
      </aside>
      <div className={`adm-backdrop ${navOpen ? 'adm-show' : ''}`} onClick={() => setNavOpen(false)} />

      <div className="adm-main">
        <header className="adm-top">
          <button type="button" className="adm-iconbtn adm-burger" onClick={() => setNavOpen(true)} aria-label="Menyu">
            <LayoutList size={18} />
          </button>
          <div className="adm-title">
            <h1>{current.label}</h1>
            <p>{current.desc}</p>
          </div>
          <div className="adm-top-actions">
            {tab !== 'new' && (
              <button type="button" className="adm-btn adm-btn-primary" onClick={() => go('new')}>
                <ListChecks size={15} /> <span>Yangi mock</span>
              </button>
            )}
            <Link href="/dashboard" className="adm-btn">
              <Globe size={15} /> <span>Saytga o&apos;tish</span>
            </Link>
          </div>
        </header>

        <div className="adm-content">
        {/* Visited tabs stay mounted (just hidden): switching back is instant — no reload, nothing lost. */}
        <KeepAlive active={tab === 'mocks'}>
          <div className="bg-white border border-line rounded-2xl p-5">
            <MocksPanel visible={tab === 'mocks'} onEdit={setEditTarget} />
          </div>
        </KeepAlive>

        <KeepAlive active={tab === 'stats'}>
          <StatsPanel />
        </KeepAlive>
        {tab === 'banners' && <CourseBannersPanel />}
        {tab === 'builder' && <MockBuilderPanel />}
        {tab === 'monitor' && <MonitorPanel />}
        {tab === 'vocab' && (
          <div className="bg-white border border-line rounded-2xl p-5">
            <VocabPanel />
          </div>
        )}
        {tab === 'support' && <SupportPanel />}
        {tab === 'notify' && <NotifyPanel />}
        {tab === 'reports' && <ReportsPanel onChanged={refreshReportCount} />}
        <KeepAlive active={tab === 'users'}>
          <UsersPanel isOwner={isOwner} />
        </KeepAlive>

        {tab === 'admins' && (
          <div className="bg-white border border-line rounded-2xl p-5">
            <AdminsPanel isOwner={isOwner} />
          </div>
        )}

        {tab === 'new' && (
          <div>
            <NewMockPlacement />
            {!newMockType && (
              <div className="grid sm:grid-cols-2 gap-3">
                <MockTypeCard
                  title="Full mock"
                  subtitle="English 2 modul (27+27) + Math 2 modul (22+22)"
                  onClick={() => switchMock('full')}
                />
                <MockTypeCard
                  title="Faqat Math"
                  subtitle="22+22 standart yoki ketma-ket 44 talik"
                  onClick={() => switchMock('math')}
                />
                <MockTypeCard
                  title="Faqat English"
                  subtitle="2 modul, 27+27 ta savol"
                  onClick={() => switchMock('english')}
                />
                <MockTypeCard
                  title="Adaptiv mock"
                  subtitle="1-modul natijasiga qarab easy yoki hard 2-modul"
                  onClick={() => switchMock('adaptive')}
                />
              </div>
            )}

            {newMockType && (
              <div className="bg-white border border-line rounded-2xl p-5">
                <button
                  onClick={() => switchMock(null)}
                  className="flex items-center gap-1.5 text-[12.5px] font-bold text-ink-faint hover:text-ink mb-4"
                >
                  <ArrowLeft size={14} /> Orqaga
                </button>
                {newMockType === 'full' && <FullMockForm />}
                {newMockType === 'math' && <MathMockForm />}
                {newMockType === 'english' && <EnglishMockForm />}
                {newMockType === 'adaptive' && <AdaptiveMockForm />}
              </div>
            )}
          </div>
        )}

        {tab === 'task' && (
          <div className="bg-white border border-line rounded-2xl p-5">
            <TaskForm />
          </div>
        )}

        <KeepAlive active={tab === 'groups'}>
          <GroupsPanel />
        </KeepAlive>

        <KeepAlive active={tab === 'pupils'}>
          <StudentsPanel />
        </KeepAlive>

        {tab === 'botsync' && (
          <div className="bg-white border border-line rounded-2xl p-5">
            <BotSyncPanel onEdit={openEditorByLabel} />
          </div>
        )}

        <KeepAlive active={tab === 'edit'}>
          <div className="bg-white border border-line rounded-2xl p-5">
            <EditTestBrowser />
          </div>
        </KeepAlive>

        {tab === 'bank' && <BankTab />}
        {editMsg && <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-[13px] text-red-700">{editMsg}</div>}
        {editTarget && <TestEditorModal key={`page-${editTarget.label}`} test={editTarget} onClose={() => setEditTarget(null)} onChanged={() => {}} />}
        </div>
      </div>
    </div>
  )
}

/** "Savol banki": the book (1925 questions: browse / edit / load) and the skill-drill import, in two views. */
function BankTab() {
  const [view, setView] = useState<'book' | 'test' | 'import' | 'skill'>('book')
  const picked = useBookBasket()
  const tabs: { id: typeof view; label: string }[] = [
    { id: 'book', label: 'Kitob banki — ko‘rish / tahrirlash' },
    { id: 'test', label: `Kitobdan test tuzish${picked.length ? ` (${picked.length})` : ''}` },
    { id: 'import', label: 'Kitob banki — yuklash' },
    { id: 'skill', label: 'Skill-drill import' },
  ]
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setView(t.id)}
            className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-bold transition-colors ${view === t.id ? 'bg-green text-white' : 'bg-white border border-line text-ink-soft hover:text-ink'}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="bg-white border border-line rounded-2xl p-5">
        {view === 'book' && <BookBankBrowser onGoBuilder={() => setView('test')} />}
        {view === 'test' && <BookPickFlow />}
        {view === 'import' && <BookBankImport />}
        {view === 'skill' && <SkillBankImport />}
      </div>
    </div>
  )
}

/** Mounts its children the first time the tab is opened, then only hides them — no re-fetch on every visit. */
function KeepAlive({ active, children }: { active: boolean; children: React.ReactNode }) {
  const [seen, setSeen] = useState(active)
  useEffect(() => {
    if (active) setSeen(true)
  }, [active])
  if (!seen && !active) return null
  return <div hidden={!active}>{children}</div>
}

function MockTypeCard({ title, subtitle, onClick }: { title: string; subtitle: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="text-left bg-white border border-line rounded-2xl p-5 hover:border-green transition-colors"
    >
      <div className="text-[15px] font-bold mb-1">{title}</div>
      <div className="text-[12px] text-ink-faint leading-relaxed">{subtitle}</div>
    </button>
  )
}
