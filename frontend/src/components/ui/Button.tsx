import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { LinkProps } from 'react-router-dom'

type ButtonVariant = 'primary' | 'secondary' | 'text'

interface CommonProps {
  children: ReactNode
  className?: string
  variant?: ButtonVariant
}

interface ButtonAsButton
  extends CommonProps,
    Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'children'> {
  to?: undefined
}

interface ButtonAsLink extends CommonProps, Omit<LinkProps, 'className' | 'children'> {
  to: string
}

type ButtonProps = ButtonAsButton | ButtonAsLink

const variantClass: Record<ButtonVariant, string> = {
  primary: 'btn btn--primary',
  secondary: 'btn btn--secondary',
  text: 'btn btn--text',
}

function Button(props: ButtonProps) {
  const { children, className = '', variant = 'primary' } = props
  const classes = `${variantClass[variant]}${className ? ` ${className}` : ''}`

  if ('to' in props && props.to) {
    const { to, variant: _variant, className: _className, children: _children, ...rest } = props
    return (
      <Link className={classes} to={to} {...rest}>
        {children}
      </Link>
    )
  }

  const { variant: _variant, className: _className, children: _children, ...rest } =
    props as ButtonAsButton
  return (
    <button className={classes} type="button" {...rest}>
      {children}
    </button>
  )
}

export default Button
