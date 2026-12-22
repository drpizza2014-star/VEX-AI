import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type {
  AccentColorId,
  AppSettings,
  AppearanceMode,
  GlassIntensity,
  MotionMode,
  TextSizeMode,
} from '../types/crust.ts';

const STORAGE_KEY = 'crust-ai-settings-v1';

const DEFAULT_SETTINGS: AppSettings = {
  appearance: 'dark',
  glassIntensity: 'standard',
  motion: 'system',
  textSize: 'default',
  accentColor: 'graphite',
  increaseContrast: false,
};

interface SettingsContextValue {
  settings: AppSettings;
  resolvedDark: boolean;
  effectiveMotion: 'full' | 'reduce' | 'off';
  setAppearance: (mode: AppearanceMode) => void;
  setGlassIntensity: (intensity: GlassIntensity) => void;
  setMotion: (motion: MotionMode) => void;
  setTextSize: (size: TextSizeMode) => void;
  setAccentColor: (accent: AccentColorId) => void;
  setIncreaseContrast: (enabled: boolean) => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

function loadInitialSettings(): AppSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      appearance: parsed.appearance ?? DEFAULT_SETTINGS.appearance,
      glassIntensity: parsed.glassIntensity ?? DEFAULT_SETTINGS.glassIntensity,
      motion: parsed.motion ?? DEFAULT_SETTINGS.motion,
      textSize: parsed.textSize ?? DEFAULT_SETTINGS.textSize,
      accentColor: parsed.accentColor ?? DEFAULT_SETTINGS.accentColor,
      increaseContrast: Boolean(parsed.increaseContrast),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(loadInitialSettings);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false
  );
  const [systemPrefersReducedMotion, setSystemPrefersReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  useEffect(() => {
    const darkMq = window.matchMedia('(prefers-color-scheme: dark)');
    const motionMq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onDarkChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    const onMotionChange = (e: MediaQueryListEvent) => setSystemPrefersReducedMotion(e.matches);
    darkMq.addEventListener('change', onDarkChange);
    motionMq.addEventListener('change', onMotionChange);
    return () => {
      darkMq.removeEventListener('change', onDarkChange);
      motionMq.removeEventListener('change', onMotionChange);
    };
  }, []);

  const resolvedDark =
    settings.appearance === 'dark' ||
    (settings.appearance === 'system' && systemPrefersDark);

  const effectiveMotion: 'full' | 'reduce' | 'off' =
    settings.motion === 'off'
      ? 'off'
      : settings.motion === 'reduce' || (settings.motion === 'system' && systemPrefersReducedMotion)
      ? 'reduce'
      : 'full';

  useEffect(() => {
    const root = document.documentElement;
    if (resolvedDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.setAttribute('data-glass', settings.glassIntensity);
    root.setAttribute('data-text-size', settings.textSize);
    root.setAttribute('data-accent', settings.accentColor);
    root.setAttribute('data-contrast', settings.increaseContrast ? 'high' : 'normal');

    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', resolvedDark ? '#09090B' : '#FFFFFF');
    }

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings, resolvedDark]);

  const value = useMemo<SettingsContextValue>(
    () => ({
      settings,
      resolvedDark,
      effectiveMotion,
      setAppearance: (appearance) => setSettings((s) => ({ ...s, appearance })),
      setGlassIntensity: (glassIntensity) => setSettings((s) => ({ ...s, glassIntensity })),
      setMotion: (motion) => setSettings((s) => ({ ...s, motion })),
      setTextSize: (textSize) => setSettings((s) => ({ ...s, textSize })),
      setAccentColor: (accentColor) => setSettings((s) => ({ ...s, accentColor })),
      setIncreaseContrast: (increaseContrast) =>
        setSettings((s) => ({ ...s, increaseContrast })),
    }),
    [settings, resolvedDark, effectiveMotion]
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    throw new Error('useSettings must be used inside SettingsProvider');
  }
  return ctx;
}
