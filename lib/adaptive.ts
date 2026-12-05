/**
 * Adaptive mocks: each section has one Module 1 and TWO Module 2 versions (easy / hard).
 * Module 2 rows carry questions.module_level; the student's route is decided by the server from the
 * Module 1 result and stored once on the start record (mock_starts.routes).
 */
export type ModuleLevel = 'easy' | 'hard'
export type SectionRoutes = Partial<Record<'reading' | 'math', ModuleLevel>>
export type AdaptiveCutoffs = { reading: number; math: number }

/** Correct answers in Module 1 needed to get the hard Module 2. */
export const DEFAULT_CUTOFFS: AdaptiveCutoffs = { reading: 18, math: 14 }
/** Highest section score reachable through the easy Module 2 (an approximation, like the whole score curve). */
export const EASY_ROUTE_CAP = 600

export const isLevel = (v: unknown): v is ModuleLevel => v === 'easy' || v === 'hard'

export function cleanCutoffs(v: unknown): AdaptiveCutoffs {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const one = (x: unknown, d: number, max: number) => {
    const n = Math.round(Number(x))
    return Number.isFinite(n) && n >= 1 && n <= max ? n : d
  }
  return { reading: one(o.reading, DEFAULT_CUTOFFS.reading, 27), math: one(o.math, DEFAULT_CUTOFFS.math, 22) }
}

export function cleanRoutes(v: unknown): SectionRoutes {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const out: SectionRoutes = {}
  if (isLevel(o.reading)) out.reading = o.reading
  if (isLevel(o.math)) out.math = o.math
  return out
}

export const routeFor = (module1Correct: number, cutoff: number): ModuleLevel => (module1Correct >= cutoff ? 'hard' : 'easy')

export const capScore = (scaled: number, level: ModuleLevel | undefined) => (level === 'easy' ? Math.min(EASY_ROUTE_CAP, scaled) : scaled)
