import { Check, Copy } from 'lucide-react'
import { useState } from 'react'

function CopyCodeButton({ code, label = 'Copy code' }: { code: string; label?: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code)
      } else {
        const field = document.createElement('textarea')
        field.value = code
        field.setAttribute('readonly', '')
        field.style.position = 'fixed'
        field.style.opacity = '0'
        document.body.appendChild(field)
        field.select()
        document.execCommand('copy')
        field.remove()
      }
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  return (
    <button className="button button-outline copy-code-button" onClick={() => void copy()} type="button">
      {copied ? <Check aria-hidden="true" size={15} /> : <Copy aria-hidden="true" size={15} />}
      {copied ? 'Copied' : label}
    </button>
  )
}

export default CopyCodeButton
