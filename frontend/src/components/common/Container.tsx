import type { ReactNode } from 'react'

interface ContainerProps {
  children: ReactNode
  className?: string
}

function Container({ children, className = '' }: ContainerProps) {
  return (
    <div className={className ? `container ${className}` : 'container'}>
      {children}
    </div>
  )
}

export default Container
