import { ChevronDown, Download } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

export interface DownloadItem {
  label: string
  href: string
}

function DownloadMenu({ items, label = 'Download' }: { items: DownloadItem[]; label?: string }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const itemRefs = useRef<Array<HTMLAnchorElement | null>>([])

  useEffect(() => {
    if (!open) return
    function onPointer(event: MouseEvent | TouchEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('touchstart', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('touchstart', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  useEffect(() => {
    if (open) itemRefs.current[0]?.focus()
  }, [open])

  function onMenuKey(event: React.KeyboardEvent<HTMLDivElement>) {
    const current = itemRefs.current.findIndex((node) => node === document.activeElement)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      const next = (current + 1) % items.length
      itemRefs.current[next]?.focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      const next = (current - 1 + items.length) % items.length
      itemRefs.current[next]?.focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      itemRefs.current[0]?.focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      itemRefs.current[items.length - 1]?.focus()
    } else if (event.key === 'Tab') {
      setOpen(false)
    }
  }

  if (items.length === 0) return null

  return (
    <div className="download-menu" ref={rootRef}>
      <button
        aria-expanded={open}
        aria-haspopup="menu"
        className="button button-outline"
        onClick={() => setOpen((value) => !value)}
        ref={buttonRef}
        type="button"
      >
        <Download aria-hidden="true" size={16} /> {label}
        <ChevronDown aria-hidden="true" size={14} />
      </button>
      {open && (
        <div
          aria-label={label}
          className="download-menu-panel"
          onKeyDown={onMenuKey}
          role="menu"
        >
          <div className="download-menu-handle" aria-hidden="true" />
          {items.map((item, index) => (
            <a
              className="download-menu-item"
              download
              href={item.href}
              key={`${item.href}-${item.label}`}
              onClick={() => setOpen(false)}
              ref={(node) => {
                itemRefs.current[index] = node
              }}
              role="menuitem"
            >
              {item.label}
            </a>
          ))}
        </div>
      )}
    </div>
  )
}

export default DownloadMenu
