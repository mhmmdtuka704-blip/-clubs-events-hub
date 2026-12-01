import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext.jsx';

const AppContext = createContext(null);

function initialTheme() {
  try {
    return localStorage.getItem('campus-theme') === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function AppProvider({ children }) {
  const { user } = useAuth();
  const [theme, setTheme] = useState(initialTheme);
  const [notice, setNotice] = useState(null);
  const notify = useCallback((message, tone = 'success') => setNotice({ message, tone }), []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'dark' ? '#141e1c' : '#f9faf7');
    try {
      localStorage.setItem('campus-theme', theme);
    } catch {
      /* Optional preference storage. */
    }
  }, [theme]);
  return (
    <AppContext.Provider
      value={{
        currentUser: user,
        notify,
        notice,
        dismissNotice: () => setNotice(null),
        theme,
        toggleTheme: () => setTheme((t) => (t === 'light' ? 'dark' : 'light')),
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used inside AppProvider');
  return context;
}
