'use client'

import { useEffect, useState } from 'react'
import { ArrowRight, LogIn } from 'lucide-react'
import { BrandMark } from '@/components/brand-mark'
import { useI18n } from '@/components/i18n-provider'

const LINES = [
  'Saytimizga birinchi marta kirdingizmi?',
  'Demak, siz hali yangisiz 👋',
  '«Ro‘yxatdan o‘tish» tugmasini bosing',
  'Bepul — atigi 1 daqiqa vaqt oladi',
]

/** Types a line, waits, erases it and moves to the next one. */
function Typewriter({ lines }: { lines: string[] }) {
  const [i, setI] = useState(0)
  const [n, setN] = useState(0)
  const [erasing, setErasing] = useState(false)
  const [still, setStill] = useState(false)
  const chars = Array.from(lines[i % lines.length])

  useEffect(() => {
    setStill(window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  }, [])
  // Language switched: start the first line again.
  useEffect(() => {
    setI(0)
    setN(0)
    setErasing(false)
  }, [lines[0]])

  useEffect(() => {
    if (still) return
    const done = !erasing && n >= chars.length
    const empty = erasing && n <= 0
    const wait = done ? 2000 : empty ? 350 : erasing ? 24 : 55
    const id = setTimeout(() => {
      if (done) setErasing(true)
      else if (empty) {
        setErasing(false)
        setI((v) => (v + 1) % lines.length)
      } else setN((v) => v + (erasing ? -1 : 1))
    }, wait)
    return () => clearTimeout(id)
  }, [n, erasing, chars.length, lines.length, still])

  return (
    <p className="sbu-type" aria-label={lines.join('. ')}>
      <span aria-hidden="true">{still ? lines[2] : chars.slice(0, n).join('')}</span>
      {!still && <span className="sbu-caret" aria-hidden="true" />}
    </p>
  )
}

/** Desktop-only left half of the sign-in page: tells newcomers that they need to register first. */
export function LoginAside({ mode, onMode }: { mode: 'signin' | 'signup'; onMode: (m: 'signin' | 'signup') => void }) {
  const { t } = useI18n()
  const steps = ['Ism, email va o‘zingiz o‘ylab topgan parolni yozing', '«Ro‘yxatdan o‘tish»ni bosing', 'Tayyor — mocklarni ishlashni boshlang']
  return (
    <aside className="sbu-aside">
      <div className="sbu-chips" aria-hidden="true">
        <span>π</span>
        <span>√x</span>
        <span>800</span>
        <span>f(x)</span>
      </div>
      <div className="relative">
        <div className="flex items-center gap-3">
          <BrandMark size={46} />
          <div>
            <p className="text-xl font-bold text-white">SAT <span className="font-semibold text-white/70">by</span> <span className="sbu-accent-text">Usmon</span></p>
            <p className="text-xs text-slate-400">{t('Digital SAT tayyorgarlik platformasi')}</p>
          </div>
        </div>
      </div>
      <div className="relative">
        <Typewriter lines={LINES.map((l) => t(l))} />
        <ol className="mt-5 space-y-2.5">
          {steps.map((s, k) => (
            <li key={s} className="flex items-center gap-3 text-sm text-slate-300">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-orange-500/40 bg-orange-600/15 text-xs font-bold text-orange-300">{k + 1}</span>
              {t(s)}
            </li>
          ))}
        </ol>
        <button
          type="button"
          onClick={() => onMode(mode === 'signup' ? 'signin' : 'signup')}
          className="mt-6 inline-flex items-center gap-2 rounded-xl border border-orange-500/50 bg-orange-600/15 px-5 py-3 text-sm font-semibold text-orange-200 transition hover:bg-orange-600/30"
        >
          {mode === 'signup' ? (
            <>
              <LogIn className="h-4 w-4" /> {t('Hisobim bor — kirish')}
            </>
          ) : (
            <>
              {t('Men yangiman — ro‘yxatdan o‘tish')} <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </div>
      <p className="relative text-xs text-slate-500">© SAT by Usmon</p>
    </aside>
  )
}
