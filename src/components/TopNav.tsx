import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  ChevronLeft,
  Clapperboard,
  Code2,
  Crown,
  Download,
  Globe,
  HardDrive,
  Layers,
  Menu,
  MessageSquare,
  MessageSquarePlus,
  Settings,
  Users,
  Wand2,
  X,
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

const MOBILE_MENU_TABS: Array<{ id: ActiveTab; label: string; icon: typeof MessageSquare }> = [
  ...DESKTOP_TABS,
  { id: 'download', label: 'Android App', icon: Download },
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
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

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMobileMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [mobileMenuOpen]);

  return (
    <header
      ref={menuRef}
      className="sticky top-0 z-30 shrink-0 w-full border-b border-[#242424] bg-[#111111]/95 backdrop-blur-md safe-top-header safe-x"
    >
      <div className="w-full h-12 md:h-14 px-2.5 sm:px-5 flex items-center justify-between gap-2 min-w-0">
        {/* Left: Back on mobile + Brand */}
        <div className="flex items-center gap-1 sm:gap-2 min-w-0 shrink-0">
          <button
            type="button"
            onClick={() => onChangeTab('assistant')}
            aria-label="Back to VEX AI chat"
            className="md:hidden min-w-[38px] min-h-[38px] -ml-1 rounded-xl inline-flex items-center justify-center text-[#A5A49F] hover:text-[#F5F4F0] hover:bg-[#2B2B28] cursor-pointer shrink-0"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onChangeTab('assistant')}
            className="inline-flex items-center gap-2 min-h-[38px] cursor-pointer min-w-0"
          >
            <VexLogoMark size={24} />
            <span className="hidden md:inline font-display font-semibold tracking-[0.06em] text-[15px] text-[#F5F4F0] whitespace-nowrap">
              VEX <span className="font-semibold text-[#D97757]">AI</span>
            </span>
            <span className="md:hidden font-display font-semibold text-sm text-[#F5F4F0] truncate max-w-[140px]">
              {TAB_TITLE[activeTab]}
            </span>
          </button>
        </div>

        {/* Center: Desktop nav tabs */}
        <nav
          aria-label="Main navigation"
          className="hidden md:flex items-center gap-1 p-1 rounded-xl bg-[#1B1B19] border border-[#343431] min-w-0 max-w-full overflow-x-auto no-scrollbar"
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
                    ? 'text-[#F5F4F0]'
                    : isProTab
                    ? 'text-[#D97757] hover:text-[#F5F4F0]'
                    : 'text-[#A5A49F] hover:text-[#F5F4F0]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={isFullMotion ? 'vex-topnav-active' : undefined}
                    transition={indicatorTransition}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-lg bg-[#20201E] border border-[#343431]"
                  />
                )}
                <Icon
                  className={`relative z-10 w-4 h-4 shrink-0 ${
                    active || isProTab ? 'text-[#D97757]' : ''
                  }`}
                  aria-hidden="true"
                />
                <span className="relative z-10">{label}</span>
              </motion.button>
            );
          })}
        </nav>

        {/* Right: Actions */}
        <div className="flex items-center gap-1 shrink-0">
          <LiveStatusBadge variant="compact" className="hidden sm:inline-flex mr-0.5" />
          {onOpenNotifications && (
            <button
              type="button"
              onClick={onOpenNotifications}
              aria-label={`Notifications${unreadNotificationsCount > 0 ? ` (${unreadNotificationsCount} unread)` : ''}`}
              className="relative min-w-[38px] min-h-[38px] md:min-w-[42px] md:min-h-[42px] rounded-xl inline-flex items-center justify-center text-[#A5A49F] hover:text-[#F5F4F0] hover:bg-[#2B2B28] cursor-pointer"
            >
              <Bell className="w-[18px] h-[18px]" aria-hidden="true" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#D97757] text-[#141413] text-[10px] font-bold flex items-center justify-center leading-none">
                  {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                </span>
              )}
            </button>
          )}

          {onNewChat && (
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onNewChat();
                onChangeTab('assistant');
              }}
              aria-label="New chat"
              className="min-w-[38px] min-h-[38px] md:min-h-[40px] md:px-3.5 rounded-xl bg-[#D97757] hover:bg-[#C86A4B] text-[#141413] text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <MessageSquarePlus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="hidden md:inline">New Chat</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-expanded={mobileMenuOpen}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="md:hidden min-w-[38px] min-h-[38px] rounded-xl inline-flex items-center justify-center text-[#A5A49F] hover:text-[#F5F4F0] hover:bg-[#2B2B28] cursor-pointer shrink-0"
          >
            {mobileMenuOpen ? (
              <X className="w-[18px] h-[18px]" aria-hidden="true" />
            ) : (
              <Menu className="w-[18px] h-[18px]" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Compact mobile navigation drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.nav
            aria-label="Mobile navigation menu"
            initial={effectiveMotion === 'off' ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={effectiveMotion === 'off' ? undefined : { opacity: 0, y: -6 }}
            transition={microTransition}
            className="md:hidden border-t border-[#343431] bg-[#1B1B19] px-3 py-2.5 max-h-[70dvh] overflow-y-auto"
          >
            <div className="grid grid-cols-2 gap-1.5">
              {MOBILE_MENU_TABS.map(({ id, label, icon: Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onChangeTab(id);
                    }}
                    className={`min-h-[42px] px-3 rounded-xl border text-left text-xs font-medium inline-flex items-center gap-2 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#2B2B28] border-[#D97757]/50 text-[#F5F4F0]'
                        : 'bg-[#20201E] border-[#343431] text-[#A5A49F] hover:text-[#F5F4F0] hover:bg-[#2B2B28]'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${active ? 'text-[#D97757]' : ''}`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}
