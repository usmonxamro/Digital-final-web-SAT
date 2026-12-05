'use client'

import { useEffect, useState } from 'react'
import { GitBranch, Loader2, Trash2 } from 'lucide-react'
import { DEFAULT_THRESHOLD, MODULE_COUNT } from '@/lib/scoring'

type Kind = 'reading' | 'math'
const NAME: Record<Kind, string> = { reading: 'English', math: 'Math' }

/**
 * "Adaptive (real SAT kabi)" block of the mock editor.
 *
 * A section becomes adaptive as soon as its «2-modul — OSON versiya» box (module_number 3) has questions:
 * after Module 1 the server counts the student's correct answers and gives the harder Module 2 (≥ threshold)
 * or the easier one. Here the admin sees which sections are adaptive, sets the threshold, and can switch
 * a section back to one Module 2 (deletes the easier version).
 */
export function AdaptivePanel({
  testLabel,
  kinds,
  easyCounts,
  onRemoved,
}: {
  testLabel: string
  kinds: Kind[]
  /** How many questions each section's easier Module 2 has right now (0 = not adaptive). */
  easyCounts: Partial<Record<Kind, number>>
  onRemoved: () => void
}) {
  const [threshold, setThreshold] = useState<Partial<Record<Kind, string>>>({})
  const [saved, setSaved] = useState<Partial<Record<Kind, number>>>({})
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    fetch(`/api/admin/test-config?testLabel=${encodeURIComponent(testLabel)}`)
      .then((r) => r.json())
      .then((d) => {
        const t = (d.config?.adaptiveThreshold ?? {}) as Partial<Record<Kind, number>>
        setSaved(t)
        setThreshold(Object.fromEntries(kinds.map((k) => [k, String(t[k] ?? DEFAULT_THRESHOLD[k])])))
      })
      .catch(() => {})
  }, [testLabel, kinds])

  async function saveThreshold() {
    setBusy(true)
    setMsg(null)
    const value: Partial<Record<Kind, number>> = {}
    for (const k of kinds) {
      const n = Number(threshold[k])
      if (Number.isFinite(n) && n >= 1) value[k] = Math.min(n, MODULE_COUNT[k])
    }
    try {
      const res = await fetch('/api/admin/test-config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ testLabel, adaptiveThreshold: value }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) setMsg({ ok: false, text: d.error ?? 'Saqlab bo‘lmadi.' })
      else {
        setSaved(value)
        setMsg({ ok: true, text: 'Chegara saqlandi.' })
      }
    } catch {
      setMsg({ ok: false, text: "Server bilan bog'lanib bo'lmadi." })
    }
    setBusy(false)
  }

  async function removeEasy(kind: Kind) {
    if (!window.confirm(`${NAME[kind]}: 2-modulning OSON versiyasi o'chirilsinmi? Bo'lim yana oddiy (bitta 2-modulli) bo'ladi.`)) return
    setBusy(true)
    setMsg(null)
    try {
      const res = await fetch('/api/admin/questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, questions: [], testLabel, moduleNumber: 3, replace: true }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) setMsg({ ok: false, text: d.error ?? "O'chirib bo'lmadi." })
      else {
        setMsg({ ok: true, text: `${NAME[kind]}: oson versiya o'chirildi.` })
        onRemoved()
      }
    } catch {
      setMsg({ ok: false, text: "Server bilan bog'lanib bo'lmadi." })
    }
    setBusy(false)
  }

  const dirty = kinds.some((k) => String(saved[k] ?? DEFAULT_THRESHOLD[k]) !== (threshold[k] ?? ''))

  return (
    <div className="mb-4 rounded-2xl border border-line bg-[var(--surface-2,#f8fafc)] p-4">
      <div className="mb-1 flex items-center gap-2 text-[13.5px] font-extrabold text-ink">
        <GitBranch size={16} className="text-green" /> Adaptive 2-modul (real SAT kabi)
      </div>
      <p className="mb-3 text-[12px] leading-relaxed text-ink-faint">
        «2-modul — OSON versiya» qutisiga savol yuklasangiz, o&apos;sha bo&apos;lim adaptive bo&apos;ladi: o&apos;quvchi 1-modulda chegaradan
        kam to&apos;g&apos;ri topsa — oson 2-modul, ko&apos;p topsa — qiyin (oddiy) 2-modul chiqadi. Ball ham real SAT kabi hisoblanadi: oson yo&apos;lda
        maksimal ~640, qiyin savollar ko&apos;proq ball beradi. Oson versiya bo&apos;sh bo&apos;lsa — bo&apos;lim oddiy (adaptive emas).
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {kinds.map((k) => {
          const n = easyCounts[k] ?? 0
          return (
            <div key={k} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white px-3 py-2.5">
              <span className="min-w-[64px] text-[13px] font-bold text-ink">{NAME[k]}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${n > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'}`}
              >
                {n > 0 ? `Adaptive · oson: ${n} ta` : 'Oddiy'}
              </span>
              <label className="ml-auto flex items-center gap-1.5 text-[12px] text-ink-soft">
                Qiyin 2-modul: ≥
                <input
                  inputMode="numeric"
                  value={threshold[k] ?? ''}
                  onChange={(e) => setThreshold((t) => ({ ...t, [k]: e.target.value.replace(/[^0-9]/g, '').slice(0, 2) }))}
                  className="w-12 rounded-[8px] border border-line px-1.5 py-1 text-center text-[13px] font-bold focus:border-green focus:outline-none"
                />
                / {MODULE_COUNT[k]}
              </label>
              {n > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => removeEasy(k)}
                  title="Oson versiyani o'chirish"
                  className="flex size-7 items-center justify-center rounded-lg border border-line text-red-600 hover:border-red-400 disabled:opacity-40"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          )
        })}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!dirty || busy}
          onClick={saveThreshold}
          className="inline-flex items-center gap-1.5 rounded-[9px] bg-green px-3.5 py-1.5 text-[12.5px] font-bold text-white disabled:opacity-40"
        >
          {busy && <Loader2 size={13} className="animate-spin" />} Chegarani saqlash
        </button>
        <span className="text-[11.5px] text-ink-faint">
          Standart: English {DEFAULT_THRESHOLD.reading}/27, Math {DEFAULT_THRESHOLD.math}/22 (~60%).
        </span>
        {msg && <span className={`text-[12px] font-bold ${msg.ok ? 'text-green' : 'text-red-600'}`}>{msg.text}</span>}
      </div>
    </div>
  )
}
