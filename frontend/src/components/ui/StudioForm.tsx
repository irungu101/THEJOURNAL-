import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react'
import { LoaderCircle } from 'lucide-react'
import './StudioForm.css'

interface FieldShellProps {
  label: ReactNode
  hint?: ReactNode
  error?: string
  wide?: boolean
  required?: boolean
  className?: string
}

export function FormField({
  label,
  hint,
  error,
  wide,
  required,
  className = '',
  children,
}: FieldShellProps & { children: ReactNode }) {
  return (
    <label
      className={`studio-form-field${wide ? ' is-wide' : ''} ${
        error ? 'has-error' : ''
      } ${className}`.trim()}
    >
      <span className="studio-form-label">
        {label}
        {required && (
          <b aria-hidden="true" className="studio-form-required">
            {' '}
            *
          </b>
        )}
      </span>
      {children}
      {hint && <small className="studio-form-hint">{hint}</small>}
      {error && <span className="studio-form-field-error">{error}</span>}
    </label>
  )
}

type ControlExtra = { className?: string }

export function Input({
  className = '',
  ...props
}: InputHTMLAttributes<HTMLInputElement> & ControlExtra) {
  return (
    <input
      {...props}
      className={`studio-form-control ${className}`.trim()}
    />
  )
}

export function Textarea({
  className = '',
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & ControlExtra) {
  return (
    <textarea
      {...props}
      className={`studio-form-control studio-form-textarea ${className}`.trim()}
    />
  )
}

export function Select({
  className = '',
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & ControlExtra) {
  return (
    <select {...props} className={`studio-form-control ${className}`.trim()}>
      {children}
    </select>
  )
}

export function Switch({
  label,
  description,
  checked,
  onChange,
  disabled,
  name,
  className = '',
}: {
  label: ReactNode
  description?: ReactNode
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  name?: string
  className?: string
}) {
  return (
    <label
      className={`studio-form-switch${disabled ? ' is-disabled' : ''} ${className}`.trim()}
    >
      <input
        checked={checked}
        disabled={disabled}
        name={name}
        onChange={(event) => onChange(event.target.checked)}
        type="checkbox"
      />
      <span aria-hidden="true" className="studio-form-switch-ui" />
      <span className="studio-form-switch-copy">
        <strong>{label}</strong>
        {description && <small>{description}</small>}
      </span>
    </label>
  )
}

export interface RadioCardOption<T extends string> {
  value: T
  label: ReactNode
  description?: ReactNode
  disabled?: boolean
}

export function RadioCards<T extends string>({
  name,
  legend,
  options,
  value,
  onChange,
  className = '',
}: {
  name: string
  legend?: ReactNode
  options: Array<RadioCardOption<T>>
  value: T
  onChange: (value: T) => void
  className?: string
}) {
  return (
    <fieldset className={`studio-form-radio-cards ${className}`.trim()}>
      {legend && <legend>{legend}</legend>}
      <div className="studio-form-radio-grid">
        {options.map((option) => (
          <label
            className={`studio-form-radio-card${
              option.value === value ? ' is-selected' : ''
            }${option.disabled ? ' is-disabled' : ''}`}
            key={option.value}
          >
            <input
              checked={option.value === value}
              disabled={option.disabled}
              name={name}
              onChange={() => onChange(option.value)}
              type="radio"
              value={option.value}
            />
            <span>
              <strong>{option.label}</strong>
              {option.description && <small>{option.description}</small>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function FormSection({
  title,
  description,
  children,
  className = '',
}: {
  title?: ReactNode
  description?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`studio-form-section ${className}`.trim()}>
      {(title || description) && (
        <header className="studio-form-section-heading">
          {title && <h2>{title}</h2>}
          {description && <p>{description}</p>}
        </header>
      )}
      {children}
    </section>
  )
}

export function ActionBar({
  children,
  className = '',
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div className={`studio-form-actionbar ${className}`.trim()}>{children}</div>
  )
}

export function Button({
  variant = 'primary',
  loading = false,
  disabled,
  children,
  className = '',
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger'
  loading?: boolean
}) {
  return (
    <button
      {...props}
      className={`studio-form-button is-${variant} ${className}`.trim()}
      disabled={disabled || loading}
      type={type}
    >
      {loading && (
        <LoaderCircle aria-hidden="true" className="studio-spin" size={15} />
      )}
      {children}
    </button>
  )
}
