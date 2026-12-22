import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import robotSpriteSheetSrc from '../assets/crust-robot-spritesheet.png';
import {
  CHAT_TIPS,
  GREETING_DURATION_MS,
  ROBOT_MASCOT_LABEL,
  ROBOT_SPRITE_CONFIG,
  SLEEP_BOB_INTERVAL_MS,
  WAKE_COOLDOWN_MS,
  WAKE_DURATION_MS,
  canWakeRobotFromTap,
  getRobotSpriteDisplayState,
  getTipsHiddenStorageKey,
  pickNextRobotQuote,
  readTipsHiddenPreference,
  resolveTimeGreeting,
  shouldShowTipsHelper,
  writeTipsHiddenPreference,
  type StorageLike,
} from '../config/tipsConfig.ts';
import { useSettings } from '../context/SettingsContext.tsx';
import type { AuthUser, PublicBakeryConfig } from '../types/crust.ts';

export {
  getTipsHiddenStorageKey,
  pickNextRobotQuote,
  readTipsHiddenPreference,
  resolveTimeGreeting,
  shouldShowTipsHelper,
  writeTipsHiddenPreference,
  type StorageLike,
};

type RobotBehaviorState = 'sleeping' | 'awake' | 'greeting';

// Module-level flag ensures app-open greeting appears once per app open,
// NOT on every page/tab switch, with zero storage writes.
let hasShownAppOpenGreeting = false;

export function resetAppOpenGreetingForTest(): void {
  hasShownAppOpenGreeting = false;
}

interface TipsHelperProps {
  currentUser?: AuthUser | null;
  bakeryConfig?: PublicBakeryConfig | null;
}

function PixelSpriteCell({
  frameIndex,
  displaySizePx = ROBOT_SPRITE_CONFIG.displaySizePx,
  className = '',
}: {
  frameIndex: number;
  displaySizePx?: number;
  className?: string;
}) {
  const { frameCount } = ROBOT_SPRITE_CONFIG;
  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 pixel-art-sprite select-none pointer-events-none ${className}`}
      style={{
        width: `${displaySizePx}px`,
        height: `${displaySizePx}px`,
        backgroundImage: `url(${robotSpriteSheetSrc})`,
        backgroundRepeat: 'no-repeat',
        backgroundSize: `${frameCount * 100}% 100%`,
        backgroundPosition: `${(frameIndex / (frameCount - 1)) * 100}% 0%`,
      }}
    />
  );
}

export function TipsHelper({ currentUser = null, bakeryConfig = null }: TipsHelperProps) {
  const { effectiveMotion } = useSettings();
  const reduceMotion = effectiveMotion !== 'full';
  const userKey = currentUser?.id ?? null;

  const [hiddenByUser, setHiddenByUser] = useState<boolean>(() =>
    readTipsHiddenPreference(userKey)
  );
  const [isPageVisible, setIsPageVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'
  );

  // Determine initial app-open greeting once per app launch (no localStorage/sessionStorage)
  const initialGreetingRef = useRef<string | null>(null);
  if (initialGreetingRef.current === null) {
    if (!hasShownAppOpenGreeting) {
      hasShownAppOpenGreeting = true;
      initialGreetingRef.current = resolveTimeGreeting();
    } else {
      initialGreetingRef.current = '';
    }
  }

  const [behaviorState, setBehaviorState] = useState<RobotBehaviorState>(() =>
    initialGreetingRef.current ? 'greeting' : 'sleeping'
  );
  const [bubbleText, setBubbleText] = useState<string>(() =>
    initialGreetingRef.current || ''
  );
  const [animFrameToggle, setAnimFrameToggle] = useState<0 | 1>(0);
  const [wakeEpoch, setWakeEpoch] = useState(0);

  const lastQuoteShownAtRef = useRef<number | null>(null);
  const recentQuotesRef = useRef<string[]>([]);
  const sleepTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setHiddenByUser(readTipsHiddenPreference(userKey));
    recentQuotesRef.current = [];
  }, [userKey]);

  // Pause animations when tab/app goes into the background to save battery
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibilityChange = () => {
      setIsPageVisible(document.visibilityState !== 'hidden');
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const isVisible = shouldShowTipsHelper({
    configEnabled: bakeryConfig?.TIPS_ENABLED,
    hiddenByUser,
    tipsCount: CHAT_TIPS.length,
  });

  // Auto-return to sleep after app-open greeting (~6s) or tap-wake (~6s)
  useEffect(() => {
    if (!isVisible || behaviorState === 'sleeping') return;
    const duration =
      behaviorState === 'greeting' ? GREETING_DURATION_MS : WAKE_DURATION_MS;
    if (sleepTimerRef.current !== null) {
      window.clearTimeout(sleepTimerRef.current);
    }
    sleepTimerRef.current = window.setTimeout(() => {
      setBehaviorState('sleeping');
      setBubbleText('');
      sleepTimerRef.current = null;
    }, duration);

    return () => {
      if (sleepTimerRef.current !== null) {
        window.clearTimeout(sleepTimerRef.current);
        sleepTimerRef.current = null;
      }
    };
  }, [isVisible, behaviorState, wakeEpoch]);

  // Two-frame sprite animation (1px sleep bob every 2s, or awake bounce alternate; paused when hidden or reduce-motion)
  useEffect(() => {
    if (!isVisible || !isPageVisible || reduceMotion) {
      setAnimFrameToggle(0);
      return;
    }
    const intervalMs =
      behaviorState === 'sleeping' ? SLEEP_BOB_INTERVAL_MS : 450;
    const timer = window.setInterval(() => {
      setAnimFrameToggle((prev) => (prev === 0 ? 1 : 0));
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isVisible, isPageVisible, reduceMotion, behaviorState]);

  const handleRobotTap = useCallback(() => {
    const now = Date.now();
    // Do not wake again within 30 seconds of the last quote
    if (!canWakeRobotFromTap(lastQuoteShownAtRef.current, now)) {
      return;
    }

    const { quote, nextHistory } = pickNextRobotQuote({
      userId: userKey,
      recentHistory: recentQuotesRef.current,
    });
    recentQuotesRef.current = nextHistory;
    lastQuoteShownAtRef.current = now;
    setBubbleText(quote);
    setBehaviorState('awake');
    setWakeEpoch((n) => n + 1);
  }, [userKey]);

  const handleHideTips = () => {
    setHiddenByUser(true);
    writeTipsHiddenPreference(true, userKey);
  };

  if (!isVisible) {
    return null;
  }

  const { isAwake, animationsPaused, spriteFrameIndex } = getRobotSpriteDisplayState({
    behaviorState,
    animFrameToggle,
    isPageVisible,
    reduceMotion,
  });
  const displayStatusText = bubbleText || 'Zzz… tap to wake';

  return (
    <div
      role="region"
      aria-label={ROBOT_MASCOT_LABEL}
      data-robot-state={behaviorState}
      data-motion-paused={animationsPaused ? 'true' : 'false'}
      className={`mb-2.5 w-full rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] px-4 py-2.5 flex items-center gap-3 min-w-0 overflow-hidden ${
        animationsPaused ? 'robot-anim-paused' : ''
      }`}
    >
      <button
        type="button"
        onClick={handleRobotTap}
        aria-label={
          isAwake
            ? `${ROBOT_MASCOT_LABEL} (${behaviorState}): ${bubbleText}`
            : `${ROBOT_MASCOT_LABEL} (sleeping). Tap to wake for a quote`
        }
        title={isAwake ? bubbleText : 'Tap to wake Crust mini bot'}
        className="relative min-w-[48px] min-h-[48px] w-12 h-12 shrink-0 rounded-xl bg-[#F4F4F5] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] flex items-center justify-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-text)]"
      >
        <div
          key={behaviorState === 'awake' ? `wake-${wakeEpoch}` : 'idle'}
          className={
            behaviorState === 'awake' && !animationsPaused
              ? 'robot-wake-bounce'
              : undefined
          }
        >
          <PixelSpriteCell
            frameIndex={spriteFrameIndex}
            displaySizePx={ROBOT_SPRITE_CONFIG.displaySizePx}
          />
        </div>

        {behaviorState === 'sleeping' && (
          <span
            aria-hidden="true"
            className={`absolute -top-1 -right-0.5 pointer-events-none ${
              !animationsPaused ? 'robot-z-float' : 'opacity-80'
            }`}
          >
            <PixelSpriteCell frameIndex={4} displaySizePx={18} />
          </span>
        )}
      </button>

      <div
        aria-live="polite"
        className="min-w-0 flex-1 flex items-center justify-between gap-2.5"
      >
        <p
          className={`min-w-0 flex-1 text-base md:text-xs leading-[1.4] break-words line-clamp-2 ${
            isAwake
              ? 'font-medium text-[#09090B] dark:text-[#FAFAFA]'
              : 'text-[#52525B] dark:text-[#A1A1AA]'
          }`}
        >
          {displayStatusText}
        </p>

        <button
          type="button"
          onClick={handleHideTips}
          aria-label="Hide tips"
          className="min-h-[48px] min-w-[48px] md:min-h-[36px] md:min-w-[36px] md:px-2.5 rounded-xl md:rounded-lg text-sm md:text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] hover:bg-[#E4E4E7] dark:hover:bg-[#18181B] inline-flex items-center justify-center gap-1 shrink-0 whitespace-nowrap cursor-pointer"
        >
          <X className="w-4 h-4 md:w-3.5 md:h-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden md:inline">Hide tips</span>
        </button>
      </div>
    </div>
  );
}
