'use client'

import { useState } from 'react'
import { BookOpen, ListChecks } from 'lucide-react'
import { BookReader } from '@/components/admin/book-reader'
import { BookTestBuilder } from '@/components/admin/book-test-builder'
import { useBookBasket } from '@/components/admin/book-basket'

/**
 * «Kitobdan mock tuzish» — two steps, one basket: read the book end to end and tick questions,
 * then arrange the ticked ones and create the DRAFT mock.
 */
export function BookPickFlow() {
  const [view, setView] = useState<'read' | 'build'>('read')
  const picked = useBookBasket()
  const btn = (on: boolean) =>
    `inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[13px] font-bold ${
      on ? 'bg-green text-white' : 'border border-line bg-white text-ink-soft hover:text-ink'
    }`
  return (
    <div className="min-w-0">
      <div className="mb-3 flex flex-wrap gap-1.5">
        <button type="button" className={btn(view === 'read')} onClick={() => setView('read')}>
          <BookOpen size={14} /> 1. Kitobni varaqlash
        </button>
        <button type="button" className={btn(view === 'build')} onClick={() => setView('build')}>
          <ListChecks size={14} /> 2. Tanlanganlardan mock ({picked.length})
        </button>
      </div>
      {view === 'read' ? <BookReader onGoBuild={() => setView('build')} /> : <BookTestBuilder onBrowse={() => setView('read')} />}
    </div>
  )
}
