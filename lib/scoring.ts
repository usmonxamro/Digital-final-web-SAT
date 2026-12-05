/**
 * Digital SAT style scoring (200–800 per section, 400–1600 total).
 *
 * How the real test works (and what this mirrors):
 *  1. MULTISTAGE ADAPTIVE: every section has Module 1 (mixed difficulty) and
 *     then one of TWO Module 2 versions — a harder one or an easier one —
 *     chosen by how well the student did in Module 1.
 *  2. THE ROUTE CAPS THE SCORE: the easier Module 2 can't lead to a top score.
 *     A perfect lower-route student lands around 600–650; the harder route is
 *     the only way to 700+ and 800.
 *  3. NOT EVERY QUESTION IS WORTH THE SAME: College Board uses IRT, so a hard
 *     question answered correctly moves the score more than an easy one.
 *     Here: each question's `difficulty` gives it a weight (see WEIGHT).
 *  4. NO PENALTY FOR GUESSING: a wrong answer and an omitted one both score 0.
 *
 * College Board never publishes the exact curve of a form, so the tables below
 * are built from the official Bluebook practice tests' published conversions
 * (upper route) and the commonly observed lower-route ceiling. Scores are
 * rounded to 10, like the real report.
 */

export type SectionKindScore = 'reading' | 'math'
/** Which Module 2 the student got. null = the mock has only one Module 2 (not adaptive). */
export type Route = 'hard' | 'easy'

/** Questions on a full-length section of the real test. */
export const STANDARD_COUNT: Record<SectionKindScore, number> = { reading: 54, math: 44 }
export const MODULE_COUNT: Record<SectionKindScore, number> = { reading: 27, math: 22 }

/**
 * Default routing threshold: this many Module 1 answers correct (or more) → harder Module 2.
 * ~60 % of the module, which is close to where Bluebook routes students. The admin can
 * change it per mock (test_configs.adaptive_threshold).
 */
export const DEFAULT_THRESHOLD: Record<SectionKindScore, number> = { reading: 16, math: 13 }

/** IRT-like weight of one question by its difficulty (unknown difficulty = Medium). */
export const WEIGHT: Record<string, number> = { Easy: 0.85, Medium: 1, Hard: 1.2 }

type Anchor = [raw: number, scaled: number]

/** raw (out of STANDARD_COUNT) → scaled, linear between anchors. */
const TABLES: Record<SectionKindScore, Record<Route, Anchor[]>> = {
  reading: {
    hard: [
      [0, 200], [5, 250], [10, 320], [16, 390], [20, 430], [24, 470], [28, 510], [32, 550], [36, 590],
      [40, 630], [44, 670], [46, 690], [48, 710], [50, 740], [52, 760], [53, 780], [54, 800],
    ],
    easy: [
      [0, 200], [5, 240], [10, 290], [14, 330], [18, 370], [22, 400], [26, 430], [30, 460], [34, 490],
      [38, 520], [42, 550], [46, 580], [50, 610], [54, 640],
    ],
  },
  math: {
    hard: [
      [0, 200], [5, 320], [10, 410], [13, 450], [16, 480], [20, 520], [24, 560], [28, 600], [32, 640],
      [34, 670], [36, 690], [38, 720], [40, 740], [41, 760], [42, 770], [43, 790], [44, 800],
    ],
    easy: [
      [0, 200], [4, 260], [8, 320], [12, 370], [16, 410], [20, 440], [24, 470], [28, 500], [32, 530],
      [36, 560], [40, 600], [44, 640],
    ],
  },
}

function interpolate(table: Anchor[], raw: number): number {
  if (raw <= table[0][0]) return table[0][1]
  for (let i = 1; i < table.length; i++) {
    const [x1, y1] = table[i]
    if (raw <= x1) {
      const [x0, y0] = table[i - 1]
      return y0 + ((raw - x0) / (x1 - x0)) * (y1 - y0)
    }
  }
  return table[table.length - 1][1]
}

const round10 = (n: number) => Math.min(800, Math.max(200, Math.round(n / 10) * 10))

/** Highest score reachable on a route (shown on the report). */
export function routeCeiling(kind: SectionKindScore, route: Route | null): number {
  const t = TABLES[kind][route ?? 'hard']
  return t[t.length - 1][1]
}

export type ScoredItem = { correct: boolean; difficulty?: string | null }

/**
 * Scaled section score from the questions that were actually presented.
 *  - items: every presented question (omitted ones as correct:false);
 *  - total: how many questions the section presented (items missing from the list count as wrong, weight 1);
 *  - route: which Module 2 was taken (null = not adaptive → standard full-form curve).
 */
export function scaleSection(kind: SectionKindScore, items: ScoredItem[], total: number, route: Route | null): number {
  if (total <= 0) return 200
  let got = 0
  let all = 0
  for (const it of items.slice(0, total)) {
    const w = WEIGHT[it.difficulty ?? ''] ?? 1
    all += w
    if (it.correct) got += w
  }
  all += Math.max(0, total - items.length) // never-sent questions
  const acc = all > 0 ? Math.min(1, got / all) : 0
  const raw = acc * STANDARD_COUNT[kind]
  return round10(interpolate(TABLES[kind][route ?? 'hard'], raw))
}

/** Legacy helper (no difficulty, no route): standard curve, proportional to the section length. */
export function scaleScore(correct: number, total: number, kind: SectionKindScore = 'math'): number {
  if (total <= 0) return 200
  const items: ScoredItem[] = Array.from({ length: total }, (_, i) => ({ correct: i < correct }))
  return scaleSection(kind, items, total, null)
}

/** Harder or easier Module 2, from the Module 1 result. */
export function routeFor(kind: SectionKindScore, module1Correct: number, threshold?: number | null): Route {
  const t = typeof threshold === 'number' && threshold > 0 ? threshold : DEFAULT_THRESHOLD[kind]
  return module1Correct >= t ? 'hard' : 'easy'
}

/** Cleans test_configs.adaptive_threshold. */
export function cleanThreshold(v: unknown): Partial<Record<SectionKindScore, number>> | null {
  if (!v || typeof v !== 'object') return null
  const out: Partial<Record<SectionKindScore, number>> = {}
  for (const k of ['reading', 'math'] as const) {
    const n = Number((v as Record<string, unknown>)[k])
    if (Number.isFinite(n) && n >= 1) out[k] = Math.min(Math.round(n), MODULE_COUNT[k])
  }
  return Object.keys(out).length ? out : null
}

export type SectionResult = {
  correct: number
  incorrect: number
  omitted: number
  total: number
  scaled: number
  /** Which Module 2 the student got (adaptive mocks only). */
  route?: Route | null
  /** Highest score possible on that route. */
  ceiling?: number
}

export function buildSectionResult(
  correctCount: number,
  incorrectCount: number,
  omittedCount: number,
  total: number,
  scaled?: number,
  route?: Route | null,
  kind?: SectionKindScore,
): SectionResult {
  return {
    correct: correctCount,
    incorrect: incorrectCount,
    omitted: omittedCount,
    total,
    scaled: scaled ?? scaleScore(correctCount, total, kind ?? 'math'),
    ...(route !== undefined ? { route, ceiling: routeCeiling(kind ?? 'math', route) } : {}),
  }
}
