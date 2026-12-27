import React, { createContext, useContext, useLayoutEffect, useState, useSyncExternalStore } from 'react';

type Theme = 'light' | 'dark';

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
}

export const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

/** Holds a theme only while it differs from the system's. `public/theme.js` reads it before the page is drawn. */
const CHOICE = 'theme-choice';

const systemDark = () => window.matchMedia('(prefers-color-scheme: dark)');
const systemTheme = (): Theme => (systemDark().matches ? 'dark' : 'light');
const followSystem = (onChange: () => void) => {
  const query = systemDark();
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

const storedChoice = (): Theme | null => {
  const saved = localStorage.getItem(CHOICE);
  return saved === 'light' || saved === 'dark' ? saved : null;
};

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const system = useSyncExternalStore(followSystem, systemTheme);
  const [choice, setChoice] = useState(storedChoice);
  const theme = choice ?? system;

  // Before the browser draws, so that no frame shows the old colours with the new state.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(theme);
    root.style.colorScheme = theme;
  }, [theme]);

  // Switching back to what the system uses means following it again.
  const toggleTheme = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    if (next === system) {
      localStorage.removeItem(CHOICE);
      setChoice(null);
    } else {
      localStorage.setItem(CHOICE, next);
      setChoice(next);
    }
  };

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
