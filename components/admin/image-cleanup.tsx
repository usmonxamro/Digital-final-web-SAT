'use client'

import { useEffect, useState } from 'react'
import { Loader2, Trash2 } from 'lucide-react'

/** Shows up only when «question-images» holds unused copies of pictures that are in use; one click removes them. */
export function ImageCleanupNote() {
  const [info, setInfo] = useState<{ count: number; bytes: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/admin/image-cleanup')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && typeof d.count === 'number' && setInfo(d))
      .catch(() => {})
  }, [])

  async function clean() {
    setBusy(true)
    const r = await fetch('/api/admin/image-cleanup', { method: 'POST' }).catch(() => null)
    const d = r ? await r.json().catch(() => ({})) : {}
    setBusy(false)
    if (r?.ok) {
      setDone(`${d.removed} ta ortiqcha nusxa o‘chirildi.`)
      setInfo(null)
    } else setDone(d.error ?? 'O‘chirib bo‘lmadi.')
  }

  if (done) return <div className="mb-2 text-[12.5px] font-semibold text-green-deep">{done}</div>
  if (!info || info.count === 0) return null
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900">
      <span>
        Serverda <b>{info.count}</b> ta ortiqcha rasm nusxasi bor ({Math.round(info.bytes / 1024)} KB) — ular hech qayerda
        ishlatilmaydi, aynan shu rasmning boshqa nusxasi savollarda turibdi.
      </span>
      <button
        type="button"
        onClick={clean}
        disabled={busy}
        className="ml-auto flex items-center gap-1 rounded-md bg-amber-600 px-2.5 py-1 font-bold text-white disabled:opacity-50"
      >
        {busy ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />} Tozalash
      </button>
    </div>
  )
}
