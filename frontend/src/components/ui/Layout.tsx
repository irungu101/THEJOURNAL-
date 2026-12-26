import type { ElementType, ReactNode } from 'react'
import './Layout.css'

interface PageContainerProps {
  children: ReactNode
  className?: string
  as?: ElementType
}

export function PageContainer({
  children,
  className = '',
  as: Tag = 'div',
}: PageContainerProps) {
  return (
    <Tag className={className ? `page-container ${className}` : 'page-container'}>
      {children}
    </Tag>
  )
}

interface PageHeaderProps {
  title: string
  description?: string
  id?: string
  headingLevel?: 1 | 2 | 3
  actions?: ReactNode
  className?: string
}

export function PageHeader({
  title,
  description,
  id,
  headingLevel = 1,
  actions,
  className = '',
}: PageHeaderProps) {
  const Heading = `h${headingLevel}` as ElementType
  return (
    <header className={className ? `page-header ${className}` : 'page-header'}>
      <div className="page-header-copy">
        <Heading id={id}>{title}</Heading>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="page-header-actions">{actions}</div>}
    </header>
  )
}

interface CardProps {
  children: ReactNode
  className?: string
  as?: ElementType
}

export function Card({ children, className = '', as: Tag = 'article' }: CardProps) {
  return (
    <Tag className={className ? `card ${className}` : 'card'}>{children}</Tag>
  )
}

interface CardGridProps {
  children: ReactNode
  className?: string
}

export function CardGrid({ children, className = '' }: CardGridProps) {
  return (
    <div className={className ? `card-grid ${className}` : 'card-grid'}>
      {children}
    </div>
  )
}
