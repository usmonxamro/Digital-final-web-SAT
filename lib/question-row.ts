import type { Question } from '@/lib/test-data'

/** A `questions` row as the student sees it: NO answer key, NO explanation. */
export function publicQuestion(row: Record<string, any>): Question {
  return {
    id: row.id,
    type: row.type,
    difficulty: row.difficulty ?? undefined,
    domain: row.domain ?? undefined,
    passage: row.passage ?? undefined,
    underline: row.underline ?? undefined,
    prompt: row.prompt,
    equations: row.equations ?? undefined,
    image: row.image ?? undefined,
    choices: row.choices ?? undefined,
    layout: row.layout ?? undefined,
    moduleNumber: row.module_number === 1 || row.module_number === 2 ? row.module_number : undefined,
    moduleLevel: row.module_level === 'easy' || row.module_level === 'hard' ? row.module_level : undefined,
  }
}
