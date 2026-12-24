import { useEffect, useRef, useState } from 'react';

export interface KeyboardViewportState {
  /** True while a soft keyboard appears open (real viewport shrink or mobile composer focus). */
  isKeyboardOpen: boolean;
  /** Real measured keyboard height difference in px when measurable, never hardcoded. */
  keyboardHeight: number;
  /**
   * Explicit height in px ONLY when visualViewport is smaller than window.innerHeight
   * (e.g., WebViews/iOS that do not honor interactive-widget=resizes-content).
   * Returns null when native CSS `h-dvh` already matches the visible area to prevent double adjustment.
   */
  constrainedHeight: number | null;
  /** Visual viewport top offset when scrolled while keyboard is open (typically 0 on Android adjustResize). */
  viewportOffsetTop: number;
}

const KEYBOARD_SHRINK_THRESHOLD_PX = 110;
const MANUAL_RESIZE_THRESHOLD_PX = 12;

function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return ![
      'button',
      'checkbox',
      'color',
      'file',
      'hidden',
      'image',
      'radio',
      'range',
      'reset',
      'submit',
    ].includes(type);
  }
  return (el as HTMLElement).isContentEditable === true;
}

function isLikelyMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const narrow = window.innerWidth < 768;
  const coarse =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return narrow || coarse;
}

function isEdgeToEdgeAndroidShell(): boolean {
  if (typeof window === 'undefined') return false;
  const proto = window.location?.protocol || '';
  const hasCap = Boolean((window as unknown as { Capacitor?: unknown }).Capacitor);
  const isAndroidUa = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
  const isStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  return proto === 'capacitor:' || hasCap || (isAndroidUa && isStandalone);
}

/**
 * Tracks real device keyboard open/close state using window.visualViewport
 * without hardcoding keyboard heights or double-adjusting adjustResize layouts,
 * and ensures safe-area CSS fallbacks when Android edge-to-edge WebView reports 0px.
 */
export function useKeyboardViewport(): KeyboardViewportState {
  const [state, setState] = useState<KeyboardViewportState>({
    isKeyboardOpen: false,
    keyboardHeight: 0,
    constrainedHeight: null,
    viewportOffsetTop: 0,
  });

  const baselineWidthRef = useRef<number>(typeof window !== 'undefined' ? window.innerWidth : 0);
  const baselineHeightRef = useRef<number>(typeof window !== 'undefined' ? window.innerHeight : 0);
  const rafRef = useRef<number | null>(null);
  const blurTimerRef = useRef<number | null>(null);
  const lastOffsetTopRef = useRef<number>(0);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    // Detect if WebView edge-to-edge leaves env(safe-area-inset-top) at 0px
    const syncSafeAreaFallback = () => {
      const root = document.documentElement;
      if (!isEdgeToEdgeAndroidShell()) {
        root.style.removeProperty('--vex-fallback-safe-top');
        root.style.removeProperty('--vex-fallback-safe-bottom');
        return;
      }
      const probe = document.createElement('div');
      probe.style.cssText =
        'position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);';
      document.body.appendChild(probe);
      const cs = window.getComputedStyle(probe);
      const envTop = parseFloat(cs.paddingTop) || 0;
      const envBottom = parseFloat(cs.paddingBottom) || 0;
      document.body.removeChild(probe);

      if (envTop <= 1) {
        root.style.setProperty('--vex-fallback-safe-top', '28px');
      } else {
        root.style.removeProperty('--vex-fallback-safe-top');
      }
      if (envBottom <= 1) {
        root.style.setProperty('--vex-fallback-safe-bottom', '10px');
      } else {
        root.style.removeProperty('--vex-fallback-safe-bottom');
      }
    };
    syncSafeAreaFallback();

    const vv = window.visualViewport;
    baselineWidthRef.current = window.innerWidth;
    baselineHeightRef.current = Math.max(
      window.innerHeight,
      vv ? Math.round(vv.height) : window.innerHeight
    );
    lastOffsetTopRef.current = vv ? Math.max(0, Math.round(vv.offsetTop)) : 0;

    const measure = () => {
      const currentWidth = window.innerWidth;
      const layoutHeight = window.innerHeight;
      const visualHeight = vv ? Math.round(vv.height) : layoutHeight;
      const offsetTop = vv ? Math.max(0, Math.round(vv.offsetTop)) : 0;
      lastOffsetTopRef.current = offsetTop;

      // Reset baseline on orientation change / significant width change
      if (Math.abs(currentWidth - baselineWidthRef.current) > 80) {
        baselineWidthRef.current = currentWidth;
        baselineHeightRef.current = Math.max(layoutHeight, visualHeight);
        syncSafeAreaFallback();
      }

      const activeEl = document.activeElement;
      const inputFocused = isEditableElement(activeEl);

      // Only raise resting baseline when no text input is focused
      if (!inputFocused && Math.max(layoutHeight, visualHeight) > baselineHeightRef.current) {
        baselineHeightRef.current = Math.max(layoutHeight, visualHeight);
      }

      const visibleHeight = Math.min(layoutHeight, visualHeight);
      const shrinkFromBaseline = Math.max(0, baselineHeightRef.current - visibleHeight);
      const unresizedByLayout = Math.max(0, layoutHeight - visualHeight - offsetTop);

      const shrunkOpen = shrinkFromBaseline > KEYBOARD_SHRINK_THRESHOLD_PX;
      const isKeyboardOpen = shrunkOpen || (inputFocused && isLikelyMobileDevice());

      // Prevent double adjustment: only constrain height manually if the browser's
      // layout viewport (h-dvh / innerHeight) did NOT already shrink with the keyboard.
      const constrainedHeight =
        unresizedByLayout > MANUAL_RESIZE_THRESHOLD_PX ? visualHeight : null;

      // Prevent window document panning on fixed mobile chat shells
      if (
        document.querySelector('.app-shell-fixed') &&
        (window.scrollY !== 0 || window.scrollX !== 0)
      ) {
        window.scrollTo(0, 0);
      }

      // Also update root CSS variable for smooth consumers
      const root = document.documentElement;
      if (constrainedHeight !== null) {
        root.style.setProperty('--vex-vh', `${constrainedHeight}px`);
      } else {
        root.style.removeProperty('--vex-vh');
      }

      setState((prev) => {
        if (
          prev.isKeyboardOpen === isKeyboardOpen &&
          Math.abs(prev.keyboardHeight - (shrunkOpen ? shrinkFromBaseline : 0)) < 2 &&
          prev.constrainedHeight === constrainedHeight &&
          prev.viewportOffsetTop === offsetTop
        ) {
          return prev;
        }
        return {
          isKeyboardOpen,
          keyboardHeight: shrunkOpen ? shrinkFromBaseline : 0,
          constrainedHeight,
          viewportOffsetTop: offsetTop,
        };
      });
    };

    const scheduleMeasure = () => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        measure();
      });
    };

    const handleVisualScroll = () => {
      const currentOffset = vv ? Math.max(0, Math.round(vv.offsetTop)) : 0;
      if (currentOffset === 0 && lastOffsetTopRef.current === 0) return;
      scheduleMeasure();
    };

    const handleFocusIn = () => {
      if (blurTimerRef.current !== null) {
        window.clearTimeout(blurTimerRef.current);
        blurTimerRef.current = null;
      }
      scheduleMeasure();
    };

    const handleFocusOut = () => {
      if (blurTimerRef.current !== null) {
        window.clearTimeout(blurTimerRef.current);
      }
      // Brief grace period so focus swaps within the composer don't flicker layout
      blurTimerRef.current = window.setTimeout(() => {
        blurTimerRef.current = null;
        scheduleMeasure();
      }, 45);
    };

    vv?.addEventListener('resize', scheduleMeasure);
    vv?.addEventListener('scroll', handleVisualScroll);
    window.addEventListener('resize', scheduleMeasure);
    window.addEventListener('orientationchange', scheduleMeasure);
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);

    measure();

    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      if (blurTimerRef.current !== null) window.clearTimeout(blurTimerRef.current);
      vv?.removeEventListener('resize', scheduleMeasure);
      vv?.removeEventListener('scroll', handleVisualScroll);
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('orientationchange', scheduleMeasure);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
      document.documentElement.style.removeProperty('--vex-vh');
      document.documentElement.style.removeProperty('--vex-fallback-safe-top');
      document.documentElement.style.removeProperty('--vex-fallback-safe-bottom');
    };
  }, []);

  return state;
}
