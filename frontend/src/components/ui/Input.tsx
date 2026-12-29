import type { InputHTMLAttributes } from 'react'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  hint?: string
  error?: string
}

function Input({ id, label, hint, error, className = '', ...rest }: InputProps) {
  const inputId = id ?? rest.name
  const hintId = hint && inputId ? `${inputId}-hint` : undefined
  const errorId = error && inputId ? `${inputId}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined

  return (
    <div className="ed-field">
      {label && inputId && <label htmlFor={inputId}>{label}</label>}
      <input
        aria-describedby={describedBy}
        aria-invalid={error ? true : undefined}
        className={`ed-input${className ? ` ${className}` : ''}`}
        id={inputId}
        {...rest}
      />
      {hint && (
        <span className="ed-hint" id={hintId}>
          {hint}
        </span>
      )}
      {error && (
        <span className="ed-error" id={errorId} role="alert">
          {error}
        </span>
      )}
    </div>
  )
}

export default Input
