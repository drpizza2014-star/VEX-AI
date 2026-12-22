import {
  Code2,
  Image as ImageIcon,
  MessageSquarePlus,
  Settings,
} from 'lucide-react';
import type { ActiveTab } from '../types/crust.ts';

interface MobileBottomNavProps {
  activeTab: ActiveTab;
  onNavigate: (tab: ActiveTab) => void;
  onNewChat: () => void;
  onOpenHistory?: () => void;
}

export function MobileBottomNav({
  activeTab,
  onNavigate,
  onNewChat,
}: MobileBottomNavProps) {
  const itemClass = (active: boolean) =>
    `flex-1 min-w-0 min-h-[52px] flex flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium transition-colors cursor-pointer ${
      active
        ? 'text-zinc-950 dark:text-white bg-zinc-100 dark:bg-zinc-900'
        : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
    }`;

  return (
    <nav
      aria-label="Mobile navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-[#09090B]/95 backdrop-blur-md safe-bottom safe-x"
    >
      <div className="flex items-center gap-1 px-2 py-1.5">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onNavigate('assistant');
          }}
          className={itemClass(activeTab === 'assistant')}
        >
          <MessageSquarePlus className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          <span className="truncate">New Chat</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('code')}
          className={itemClass(activeTab === 'code')}
        >
          <Code2 className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          <span className="truncate">Code</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('images')}
          className={itemClass(activeTab === 'images')}
        >
          <ImageIcon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          <span className="truncate">Images</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className={itemClass(activeTab === 'settings')}
        >
          <Settings className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          <span className="truncate">Settings</span>
        </button>
      </div>
    </nav>
  );
}
