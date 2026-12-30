// The status in the dock. A message longer than its lines ends in "…", with More under it to read the rest; the next
// message starts short again.
import { useLayoutEffect, useRef, useState } from 'react'

export function StatusLine({ text, error }: { text: string; error: boolean }) {
  const line = useRef<HTMLDivElement>(null)
  const [cut, setCut] = useState(false)
  // The message opened with More, so another one is short.
  const [openFor, setOpenFor] = useState<string | null>(null)
  const open = openFor === text
  useLayoutEffect(() => {
    const el = line.current
    if (!el) return
    // Its full height is read with the limit off: Safari lays out no more lines than it shows.
    const measure = () => {
      const was = el.dataset.open
      delete el.dataset.open
      const shown = el.clientHeight
      el.dataset.open = 'true'
      const full = el.scrollHeight
      if (was === undefined) delete el.dataset.open
      setCut(full > shown + 2)
    }
    measure()
    let width = el.clientWidth
    const box = new ResizeObserver(() => { if (el.clientWidth !== width) { width = el.clientWidth; measure() } })
    box.observe(el)
    return () => box.disconnect()
  }, [text])
  return <div className="status-box">
    <div className="timeline-status" ref={line} data-open={open || undefined} role="status" data-error={error}>{text}</div>
    {cut && <button type="button" className="link-button status-more" aria-expanded={open} onClick={() => setOpenFor(open ? null : text)}>{open ? 'Less' : 'More'}</button>}
  </div>
}
