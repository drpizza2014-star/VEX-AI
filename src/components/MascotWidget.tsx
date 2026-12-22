import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import rawMascotSvg from '../assets/mascot/crust-mini-cute.svg?raw';
import {
  MASCOT_ASSET_PATH,
  MASCOT_BUBBLE_DURATION_MS,
  MASCOT_IDLE_SLEEP_MS,
  MASCOT_LONG_PRESS_MS,
  MASCOT_PREF_CHANGED_EVENT,
  MASCOT_WAKE_BOUNCE_MS,
  readShowMascotPreference,
  stepMascotLine,
  writeShowMascotPreference,
} from '../config/mascotConfig.ts';
import { useSettings } from '../context/SettingsContext.tsx';

type MascotState = 'awake' | 'sleeping';

interface MascotWidgetProps {
  /** Monotonic activity counter incremented whenever chat messages change, stream, or composer updates. */
  activityTick: number;
}

const ALLOWED_SVG_TAGS = new Set([
  'svg',
  'defs',
  'linearGradient',
  'radialGradient',
  'stop',
  'g',
  'path',
  'ellipse',
  'circle',
  'rect',
  'line',
  'polygon',
  'polyline',
]);

const SVG_ATTR_MAP: Record<string, string> = {
  'stop-color': 'stopColor',
  'stop-opacity': 'stopOpacity',
  'stroke-width': 'strokeWidth',
  'stroke-linecap': 'strokeLinecap',
  'stroke-linejoin': 'strokeLinejoin',
  'fill-opacity': 'fillOpacity',
  'stroke-opacity': 'strokeOpacity',
  'fill-rule': 'fillRule',
  'clip-rule': 'clipRule',
  viewbox: 'viewBox',
  preserveaspectratio: 'preserveAspectRatio',
  gradientunits: 'gradientUnits',
  gradienttransform: 'gradientTransform',
};

function convertAttrName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.startsWith('on')) return '';
  if (SVG_ATTR_MAP[lower]) return SVG_ATTR_MAP[lower];
  return name;
}

function isEyeEllipseElement(el: Element): boolean {
  if (el.tagName.toLowerCase() !== 'ellipse') return false;
  if (el.hasAttribute('data-mascot-eye')) return true;
  const idAttr = (el.getAttribute('id') || '').toLowerCase();
  const classAttr = (el.getAttribute('class') || '').toLowerCase();
  if (idAttr.includes('eye') || classAttr.includes('eye')) return true;
  // Heuristic fallback if a replaced SVG has dark symmetric eye ellipses in the upper-middle face
  const fill = (el.getAttribute('fill') || '').toLowerCase();
  const rx = Number(el.getAttribute('rx') || 0);
  const ry = Number(el.getAttribute('ry') || 0);
  const cy = Number(el.getAttribute('cy') || 0);
  return (
    (fill === '#09090B' || fill === '#000' || fill === '#000000' || fill === '#1e1e1e') &&
    rx >= 3 &&
    rx <= 14 &&
    ry >= 3 &&
    ry <= 16 &&
    cy > 40 &&
    cy < 98
  );
}

function renderParsedSvgNode(
  node: Element,
  key: string,
  isSleeping: boolean
): React.ReactNode {
  const tag = node.tagName;
  if (!ALLOWED_SVG_TAGS.has(tag)) return null;

  if (isSleeping && tag.toLowerCase() === 'circle' && node.hasAttribute('data-mascot-sparkle')) {
    return null;
  }

  if (isSleeping && isEyeEllipseElement(node)) {
    const cx = Number(node.getAttribute('cx') || 0);
    const cy = Number(node.getAttribute('cy') || 0);
    const rx = Math.max(4, Number(node.getAttribute('rx') || 6));
    const strokeColor = node.getAttribute('fill') || '#09090B';
    const d = `M ${cx - rx} ${cy + 1} Q ${cx} ${cy + Math.max(4, rx * 0.75)} ${cx + rx} ${cy + 1}`;
    return (
      <path
        key={key}
        data-mascot-closed-eye="true"
        d={d}
        fill="none"
        stroke={strokeColor}
        strokeWidth={3}
        strokeLinecap="round"
      />
    );
  }

  const props: Record<string, unknown> = { key };
  for (const attr of Array.from(node.attributes)) {
    if (attr.name === 'xmlns' || attr.name === 'role' || attr.name === 'aria-label') continue;
    const reactAttr = convertAttrName(attr.name);
    if (!reactAttr) continue;
    props[reactAttr] = attr.value;
  }

  if (tag.toLowerCase() === 'svg') {
    props.className = 'w-full h-full block select-none pointer-events-none';
    props['aria-hidden'] = 'true';
    props.focusable = 'false';
  }

  const children = Array.from(node.children).map((child, idx) =>
    renderParsedSvgNode(child, `${key}-${idx}`, isSleeping)
  );

  return React.createElement(tag, props, ...children);
}

function SafeMascotSvg({
  svgText,
  isSleeping,
}: {
  svgText: string;
  isSleeping: boolean;
}) {
  const rendered = useMemo(() => {
    if (typeof DOMParser === 'undefined') return null;
    try {
      const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
      const root = doc.documentElement;
      if (!root || root.tagName.toLowerCase() !== 'svg') return null;
      return renderParsedSvgNode(root, 'mascot-svg', isSleeping);
    } catch {
      return null;
    }
  }, [svgText, isSleeping]);

  if (rendered) return <>{rendered}</>;

  return (
    <img
      src={MASCOT_ASSET_PATH}
      alt=""
      aria-hidden="true"
      className="w-full h-full object-contain select-none pointer-events-none"
    />
  );
}

export function MascotWidget({ activityTick }: MascotWidgetProps) {
  const { effectiveMotion } = useSettings();
  const reduceMotion = effectiveMotion !== 'full';

  const [isVisible, setIsVisible] = useState<boolean>(() => readShowMascotPreference());
  const [svgSource, setSvgSource] = useState<string>(rawMascotSvg);
  const [mascotState, setMascotState] = useState<MascotState>('awake');
  const [bubbleText, setBubbleText] = useState<string>('');
  const [isBouncing, setIsBouncing] = useState<boolean>(false);
  const [bounceEpoch, setBounceEpoch] = useState<number>(0);

  const needsGreetingRef = useRef<boolean>(true);
  const greetingIdxRef = useRef<number>(0);
  const tipIdxRef = useRef<number>(0);

  const idleTimerRef = useRef<number | null>(null);
  const bubbleTimerRef = useRef<number | null>(null);
  const bounceTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressedRef = useRef<boolean>(false);
  const pointerOriginRef = useRef<{ x: number; y: number } | null>(null);

  // Sync visibility when toggled in Settings or another tab
  useEffect(() => {
    const syncPref = () => {
      setIsVisible(readShowMascotPreference());
    };
    const onCustomPref = (e: Event) => {
      const custom = e as CustomEvent<{ show?: boolean }>;
      if (typeof custom.detail?.show === 'boolean') {
        setIsVisible(custom.detail.show);
      } else {
        syncPref();
      }
    };
    window.addEventListener(MASCOT_PREF_CHANGED_EVENT, onCustomPref);
    window.addEventListener('storage', syncPref);
    return () => {
      window.removeEventListener(MASCOT_PREF_CHANGED_EVENT, onCustomPref);
      window.removeEventListener('storage', syncPref);
    };
  }, []);

  // Load static asset from public/assets/mascot/crust-mini-cute.svg if updated on disk
  useEffect(() => {
    let active = true;
    fetch(MASCOT_ASSET_PATH)
      .then((res) => (res.ok ? res.text() : ''))
      .then((text) => {
        if (active && text.includes('<svg')) {
          setSvgSource(text);
        }
      })
      .catch(() => {
        // Fallback to bundled raw SVG asset
      });
    return () => {
      active = false;
    };
  }, []);

  const scheduleSleepTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
    }
    idleTimerRef.current = window.setTimeout(() => {
      setMascotState('sleeping');
      setBubbleText('');
      setIsBouncing(false);
      needsGreetingRef.current = true;
      idleTimerRef.current = null;
    }, MASCOT_IDLE_SLEEP_MS);
  }, []);

  // Reset 60s sleep countdown whenever chat activity occurs
  useEffect(() => {
    if (!isVisible) return;
    if (activityTick > 0) {
      setMascotState((prev) => (prev === 'sleeping' ? 'awake' : prev));
    }
    scheduleSleepTimer();
    return () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };
  }, [isVisible, activityTick, scheduleSleepTimer]);

  useEffect(() => {
    return () => {
      if (bubbleTimerRef.current !== null) window.clearTimeout(bubbleTimerRef.current);
      if (bounceTimerRef.current !== null) window.clearTimeout(bounceTimerRef.current);
      if (longPressTimerRef.current !== null) window.clearTimeout(longPressTimerRef.current);
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
    };
  }, []);

  const showBubbleForFourSeconds = useCallback((text: string) => {
    setBubbleText(text);
    if (bubbleTimerRef.current !== null) {
      window.clearTimeout(bubbleTimerRef.current);
    }
    bubbleTimerRef.current = window.setTimeout(() => {
      setBubbleText('');
      bubbleTimerRef.current = null;
    }, MASCOT_BUBBLE_DURATION_MS);
  }, []);

  const handleMascotTap = useCallback(() => {
    const wasSleeping = mascotState === 'sleeping';
    const stepped = stepMascotLine({
      isSleeping: wasSleeping,
      needsGreeting: needsGreetingRef.current,
      greetingIndex: greetingIdxRef.current,
      tipIndex: tipIdxRef.current,
    });

    needsGreetingRef.current = stepped.nextNeedsGreeting;
    greetingIdxRef.current = stepped.nextGreetingIndex;
    tipIdxRef.current = stepped.nextTipIndex;

    if (wasSleeping) {
      setMascotState('awake');
      setBounceEpoch((prev) => prev + 1);
      setIsBouncing(true);
      if (bounceTimerRef.current !== null) {
        window.clearTimeout(bounceTimerRef.current);
      }
      bounceTimerRef.current = window.setTimeout(() => {
        setIsBouncing(false);
        bounceTimerRef.current = null;
      }, MASCOT_WAKE_BOUNCE_MS);
    }
    showBubbleForFourSeconds(stepped.line);
    scheduleSleepTimer();
  }, [mascotState, scheduleSleepTimer, showBubbleForFourSeconds]);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pointerOriginRef.current = null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    longPressedRef.current = false;
    pointerOriginRef.current = { x: e.clientX, y: e.clientY };
    clearLongPressTimer();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressedRef.current = true;
      longPressTimerRef.current = null;
      setBubbleText('');
      setIsVisible(false);
      writeShowMascotPreference(false);
    }, MASCOT_LONG_PRESS_MS);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!pointerOriginRef.current || longPressTimerRef.current === null) return;
    const dx = Math.abs(e.clientX - pointerOriginRef.current.x);
    const dy = Math.abs(e.clientY - pointerOriginRef.current.y);
    if (dx > 10 || dy > 10) {
      clearLongPressTimer();
    }
  };

  const handlePointerUpOrCancel = () => {
    clearLongPressTimer();
  };

  const handleClick = () => {
    if (longPressedRef.current) {
      longPressedRef.current = false;
      return;
    }
    handleMascotTap();
  };

  if (!isVisible) {
    return null;
  }

  const isSleeping = mascotState === 'sleeping';

  return (
    <div
      data-testid="crust-mascot"
      data-mascot-state={mascotState}
      data-reduced-motion={reduceMotion ? 'true' : 'false'}
      style={{
        left: 'max(12px, env(safe-area-inset-left, 0px))',
        bottom: 'max(10px, calc(env(safe-area-inset-bottom, 0px) * 0.25 + 10px))',
      }}
      className={`pointer-events-none absolute z-20 flex flex-col items-start select-none ${
        reduceMotion ? 'mascot-reduced-motion' : ''
      }`}
    >
      {bubbleText && (
        <div
          role="status"
          aria-live="polite"
          data-testid="mascot-bubble"
          className="pointer-events-none mb-2 max-w-[min(272px,calc(100vw-32px))] rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] px-3 py-2 shadow-sm text-sm leading-[1.35] font-medium text-[#09090B] dark:text-[#FAFAFA]"
        >
          {bubbleText}
        </div>
      )}

      <button
        type="button"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUpOrCancel}
        onPointerCancel={handlePointerUpOrCancel}
        onPointerLeave={handlePointerUpOrCancel}
        onClick={handleClick}
        onContextMenu={(e) => e.preventDefault()}
        aria-label={
          isSleeping
            ? 'Crust mascot is sleeping. Tap to wake, or hold to hide.'
            : bubbleText
            ? `Crust mascot says: ${bubbleText}. Tap for another tip, or hold to hide.`
            : 'Crust mascot is awake. Tap for a tip, or hold to hide.'
        }
        title="Tap for a tip · Hold to hide"
        className="pointer-events-auto relative w-[56px] h-[56px] sm:w-[72px] sm:h-[72px] rounded-2xl flex items-center justify-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-text)] touch-manipulation"
      >
        <div
          key={bounceEpoch}
          className={`w-full h-full ${
            isSleeping
              ? 'mascot-sleeping-squash'
              : isBouncing && !reduceMotion
              ? 'mascot-wake-bounce'
              : !reduceMotion
              ? 'mascot-breathe'
              : ''
          }`}
        >
          <SafeMascotSvg svgText={svgSource} isSleeping={isSleeping} />
        </div>

        {isSleeping && (
          <span
            aria-hidden="true"
            data-testid="mascot-sleep-z"
            className={`pointer-events-none absolute -top-1 right-0.5 text-xs sm:text-sm font-display font-bold text-[#7C3822] dark:text-[#F7D59C] ${
              reduceMotion ? 'opacity-80' : 'mascot-sleep-z'
            }`}
          >
            z
          </span>
        )}
      </button>
    </div>
  );
}
