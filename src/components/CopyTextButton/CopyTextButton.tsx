import { useEffect, useRef, useState } from 'react'

/** A button that copies `text` and says for two seconds whether it worked. */
export default function CopyTextButton({ text, label, title, className }: {
  text: string
  label: string
  title?: string
  className?: string
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const reset = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (reset.current) clearTimeout(reset.current) }, [])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch {
      setState('failed')
    }
    if (reset.current) clearTimeout(reset.current)
    reset.current = setTimeout(() => setState('idle'), 2000)
  }

  return (
    <button type="button" className={className} title={title} onClick={() => { void copy() }}>
      <span aria-live="polite">{state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : label}</span>
    </button>
  )
}
