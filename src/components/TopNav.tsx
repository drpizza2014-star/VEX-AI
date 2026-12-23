import { motion } from 'motion/react';
import {
  Bell,
  ChevronLeft,
  Clapperboard,
  Code2,
  Crown,
  Globe,
  HardDrive,
  Layers,
  MessageSquare,
  MessageSquarePlus,
  Settings,
  Users,
  Wand2,
} from 'lucide-react';
import { LiveStatusBadge } from './LiveStatusBadge.tsx';
import { VexLogoMark } from './VexLogo.tsx';
import { useSettings } from '../context/SettingsContext.tsx';
import {
  INSTANT_TRANSITION,
  REDUCED_MOTION_TRANSITION,
  SPRING_MICRO,
  SPRING_NAVIGATION,
} from '../motion/motionTokens.ts';
import type { ActiveTab } from '../types/crust.ts';

interface TopNavProps {
  activeTab: ActiveTab;
  onChangeTab: (tab: ActiveTab) => void;
  onNewChat?: () => void;
  unreadNotificationsCount?: number;
  onOpenNotifications?: () => void;
}

const DESKTOP_TABS: Array<{ id: ActiveTab; label: string; icon: typeof MessageSquare }> = [
  { id: 'assistant', label: 'Chat', icon: MessageSquare },
  { id: 'workspace', label: 'Workspace', icon: Layers },
  { id: 'code', label: 'Code', icon: Code2 },
  { id: 'my-files', label: 'VEX Drive', icon: HardDrive },
  { id: 'video-3d', label: '3D Video', icon: Clapperboard },
  { id: 'html-studio', label: 'HTML Studio', icon: Globe },
  { id: 'prompt-engineer', label: 'Prompt Studio', icon: Wand2 },
  { id: 'vex-pro', label: 'VEX Pro', icon: Crown },
  { id: 'friends', label: 'Friends', icon: Users },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const TAB_TITLE: Record<ActiveTab, string> = {
  assistant: 'VEX AI',
  workspace: 'Workspace',
  code: 'VEX Code',
  'my-files': 'VEX Drive',
  'video-3d': '3D Video',
  'html-studio': 'HTML Studio',
  'prompt-engineer': 'Prompt Studio',
  'vex-pro': 'VEX Pro',
  friends: 'Friends',
  settings: 'Settings',
  download: 'Android App',
};

export function TopNav({
  activeTab,
  onChangeTab,
  onNewChat,
  unreadNotificationsCount = 0,
  onOpenNotifications,
}: TopNavProps) {
  const { effectiveMotion } = useSettings();
  const isFullMotion = effectiveMotion === 'full';
  const indicatorTransition =
    effectiveMotion === 'off'
      ? INSTANT_TRANSITION
      : isFullMotion
      ? SPRING_NAVIGATION
      : REDUCED_MOTION_TRANSITION;
  const microTransition =
    effectiveMotion === 'off'
      ? INSTANT_TRANSITION
      : isFullMotion
      ? SPRING_MICRO
      : REDUCED_MOTION_TRANSITION;

  return (
    <header className="sticky top-0 z-30 w-full border-b border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-[#09090B]/95 backdrop-blur-md safe-top-header safe-x">
      <div className="w-full h-14 px-3 sm:px-5 flex items-center justify-between gap-2 min-w-0">
        {/* Left: Back on mobile + Brand */}
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          <button
            type="button"
            onClick={() => onChangeTab('assistant')}
            aria-label="Back to VEX AI chat"
            className="md:hidden min-w-[44px] min-h-[44px] -ml-1 rounded-xl inline-flex items-center justify-center text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer shrink-0"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onChangeTab('assistant')}
            className="inline-flex items-center gap-2.5 min-h-[44px] cursor-pointer min-w-0"
          >
            <VexLogoMark size={26} />
            <span className="hidden md:inline font-display font-semibold tracking-[0.06em] text-[15px] text-zinc-950 dark:text-white whitespace-nowrap">
              VEX <span className="font-semibold text-[#16A34A] dark:text-[#4ADE80]">AI</span>
            </span>
            <span className="md:hidden font-display font-semibold text-[15px] text-zinc-950 dark:text-white truncate max-w-[160px]">
              {TAB_TITLE[activeTab]}
            </span>
          </button>
        </div>

        {/* Center: Desktop nav tabs */}
        <nav
          aria-label="Main navigation"
          className="hidden md:flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 min-w-0 max-w-full overflow-x-auto no-scrollbar"
        >
          {DESKTOP_TABS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            const isProTab = id === 'vex-pro';
            return (
              <motion.button
                key={id}
                type="button"
                whileTap={isFullMotion ? { scale: 0.97 } : undefined}
                transition={microTransition}
                onClick={() => onChangeTab(id)}
                className={`relative min-h-[38px] px-3 rounded-lg inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'text-zinc-950 dark:text-white'
                    : isProTab
                    ? 'text-[#15803D] dark:text-[#4ADE80] hover:text-zinc-950 dark:hover:text-white'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={isFullMotion ? 'vex-topnav-active' : undefined}
                    transition={indicatorTransition}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-lg bg-white dark:bg-[#18181B] border border-[#22C55E]/40"
                  />
                )}
                <Icon
                  className={`relative z-10 w-4 h-4 shrink-0 ${
                    active || isProTab ? 'text-[#16A34A] dark:text-[#4ADE80]' : ''
                  }`}
                  aria-hidden="true"
                />
                <span className="relative z-10">{label}</span>
              </motion.button>
            );
          })}
        </nav>

        {/* Right: Live status & Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <LiveStatusBadge variant="compact" className="hidden sm:inline-flex mr-0.5" />
          {onOpenNotifications && (
            <button
              type="button"
              onClick={onOpenNotifications}
              aria-label={`Notifications${unreadNotificationsCount > 0 ? ` (${unreadNotificationsCount} unread)` : ''}`}
              className="relative min-w-[44px] min-h-[44px] rounded-xl inline-flex items-center justify-center text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer"
            >
              <Bell className="w-[18px] h-[18px]" aria-hidden="true" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute top-2 right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#22C55E] text-[#041D0E] text-[10px] font-bold flex items-center justify-center leading-none">
                  {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                </span>
              )}
            </button>
          )}

          {onNewChat && (
            <button
              type="button"
              onClick={() => {
                onNewChat();
                onChangeTab('assistant');
              }}
              aria-label="New chat"
              className="min-w-[44px] min-h-[44px] md:px-3.5 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <MessageSquarePlus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="hidden md:inline">New Chat</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
