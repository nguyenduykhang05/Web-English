import { create } from 'zustand';
import i18n from '@/i18n';
import type { UserRole } from '@/types/domain';

export type ThemeMode = 'light' | 'dark' | 'system';
export type FontScale = 'sm' | 'md' | 'lg';
export type LangCode = 'vi' | 'en';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone: 'neutral' | 'success' | 'warning' | 'danger';
}

interface UIState {
  theme: ThemeMode;
  fontScale: FontScale;
  zenMode: boolean;
  lang: LangCode;
  previewRole: UserRole;
  sidebarCollapsed: boolean;
  mobileNavOpen: boolean;
  motionPaused: boolean;
  toasts: ToastMessage[];
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setFontScale: (scale: FontScale) => void;
  setZenMode: (zen: boolean) => void;
  toggleZenMode: () => void;
  setLang: (lang: LangCode) => void;
  toggleLang: () => void;
  setPreviewRole: (role: UserRole) => void;
  toggleSidebar: () => void;
  setMobileNavOpen: (open: boolean) => void;
  setMotionPaused: (paused: boolean) => void;
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
}

const getInitialTheme = (): ThemeMode => {
  try {
    const saved = localStorage.getItem('we-theme');
    if (saved === 'dark' || saved === 'light' || saved === 'system') return saved;
    return 'dark';
  } catch {
    return 'dark';
  }
};

const getInitialFontScale = (): FontScale => {
  try {
    const saved = localStorage.getItem('we-font-scale');
    if (saved === 'sm' || saved === 'md' || saved === 'lg') return saved;
    return 'md';
  } catch {
    return 'md';
  }
};

export const resolveEffectiveTheme = (theme: ThemeMode): 'light' | 'dark' => {
  if (theme !== 'system') return theme;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
};

const getInitialLang = (): LangCode => {
  try {
    return localStorage.getItem('we-lang') === 'en' ? 'en' : 'vi';
  } catch {
    return 'vi';
  }
};

const applyThemeToDom = (theme: ThemeMode) => {
  if (typeof document === 'undefined') return;
  const effective = resolveEffectiveTheme(theme);
  if (effective === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
  try {
    localStorage.setItem('we-theme', theme);
  } catch {
    // ignore storage errors
  }
};

const applyFontScaleToDom = (scale: FontScale) => {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.fontScale = scale;
  }
  try {
    localStorage.setItem('we-font-scale', scale);
  } catch {
    // ignore storage errors
  }
};

const applyZenToDom = (zen: boolean) => {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.zen = zen ? 'true' : 'false';
  }
};

const getInitialMotionPaused = () => {
  try {
    return localStorage.getItem('we-motion-paused') === 'true';
  } catch {
    return false;
  }
};
const applyMotionToDom = (paused: boolean) => {
  if (typeof document !== 'undefined')
    document.documentElement.dataset.motion = paused ? 'paused' : 'full';
};
const initialTheme = getInitialTheme();
const initialFontScale = getInitialFontScale();
const initialMotionPaused = getInitialMotionPaused();
applyThemeToDom(initialTheme);
applyFontScaleToDom(initialFontScale);
applyZenToDom(false);
applyMotionToDom(initialMotionPaused);

export const useUIStore = create<UIState>((set, get) => ({
  theme: initialTheme,
  fontScale: initialFontScale,
  zenMode: false,
  lang: getInitialLang(),
  previewRole: 'student',
  sidebarCollapsed: false,
  mobileNavOpen: false,
  motionPaused: initialMotionPaused,
  toasts: [],

  setTheme: (theme) => {
    applyThemeToDom(theme);
    set({ theme });
  },

  toggleTheme: () => {
    const effective = resolveEffectiveTheme(get().theme);
    const next: ThemeMode = effective === 'light' ? 'dark' : 'light';
    applyThemeToDom(next);
    set({ theme: next });
  },

  setFontScale: (fontScale) => {
    applyFontScaleToDom(fontScale);
    set({ fontScale });
  },

  setZenMode: (zenMode) => {
    applyZenToDom(zenMode);
    set({ zenMode });
  },

  toggleZenMode: () => {
    const next = !get().zenMode;
    applyZenToDom(next);
    set({ zenMode: next });
  },

  setLang: (lang) => {
    void i18n.changeLanguage(lang);
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('lang', lang);
    }
    try {
      localStorage.setItem('we-lang', lang);
    } catch {
      // ignore
    }
    set({ lang });
  },

  toggleLang: () => {
    const next: LangCode = get().lang === 'vi' ? 'en' : 'vi';
    get().setLang(next);
  },

  setPreviewRole: (previewRole) => set({ previewRole }),

  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),

  setMobileNavOpen: (mobileNavOpen) => set({ mobileNavOpen }),
  setMotionPaused: (motionPaused) => {
    applyMotionToDom(motionPaused);
    try {
      localStorage.setItem('we-motion-paused', String(motionPaused));
    } catch {
      /* Optional preference. */
    }
    set({ motionPaused });
  },

  pushToast: (toast) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...toast, id }] }));
    setTimeout(() => {
      get().dismissToast(id);
    }, 4200);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((item) => item.id !== id) })),
}));

if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
  mediaQuery.addEventListener?.('change', () => {
    const currentTheme = useUIStore.getState().theme;
    if (currentTheme === 'system') {
      applyThemeToDom('system');
    }
  });
}
