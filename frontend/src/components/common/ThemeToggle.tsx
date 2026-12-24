import { Moon, Sun } from 'lucide-react'
import { useTheme } from '../../features/theme/ThemeContext'

export default function ThemeToggle({
  className = '',
  showLabel = false,
}: {
  className?: string
  showLabel?: boolean
}) {
  const { theme, toggleTheme } = useTheme()
  const nextLabel = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'

  return (
    <button
      aria-label={showLabel ? undefined : nextLabel}
      aria-pressed={theme === 'dark'}
      className={`theme-toggle${showLabel ? ' has-label' : ''}${className ? ` ${className}` : ''}`}
      data-theme-toggle="true"
      onClick={toggleTheme}
      title={nextLabel}
      type="button"
    >
      {theme === 'dark' ? (
        <Sun aria-hidden="true" size={17} />
      ) : (
        <Moon aria-hidden="true" size={17} />
      )}
      {showLabel && <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>}
    </button>
  )
}
