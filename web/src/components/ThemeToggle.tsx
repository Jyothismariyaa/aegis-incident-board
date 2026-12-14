import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../lib/theme';

/** Two-option switch: Light | Dark. The choice is saved in this browser. */
export function ThemeToggle({ className = '' }: { className?: string }) {
  const [theme, toggle] = useTheme();
  return (
    <div className={`theme-toggle ${className}`} role="group" aria-label="Colour theme">
      <button type="button" aria-label="Light theme" aria-pressed={theme === 'light'} className={theme === 'light' ? 'on' : ''}
        onClick={() => theme !== 'light' && toggle()}>
        <Sun /> <span className="tt-label">Light</span>
      </button>
      <button type="button" aria-label="Dark theme" aria-pressed={theme === 'dark'} className={theme === 'dark' ? 'on' : ''}
        onClick={() => theme !== 'dark' && toggle()}>
        <Moon /> <span className="tt-label">Dark</span>
      </button>
    </div>
  );
}
