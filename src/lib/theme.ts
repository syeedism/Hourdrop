export type ThemeMode = 'dark' | 'light';

let activeThemeMemory: ThemeMode = 'dark';

export function getStoredTheme(): ThemeMode {
  return activeThemeMemory;
}

export function applyTheme(mode: ThemeMode): ThemeMode {
  activeThemeMemory = mode;
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.classList.toggle('dark', mode === 'dark');
    root.dataset.theme = mode;
    root.style.colorScheme = mode;

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', mode === 'dark' ? '#0B0E14' : '#F4F6FA');
    }
  }

  return mode;
}
