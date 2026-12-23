import {
  Clapperboard,
  Code2,
  Crown,
  Globe,
  HardDrive,
  Layers,
  MessageSquarePlus,
  Settings,
  Wand2,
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
    `flex-1 min-w-[56px] min-h-[52px] px-1 flex flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium transition-colors cursor-pointer shrink-0 ${
      active
        ? 'text-[#15803D] dark:text-[#4ADE80] bg-zinc-100 dark:bg-[#161619] border border-[#22C55E]/35'
        : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
    }`;

  return (
    <nav
      aria-label="Mobile navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-[#09090B]/95 backdrop-blur-md safe-bottom safe-x"
    >
      <div className="flex items-center gap-0.5 px-1.5 py-1.5 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onNavigate('assistant');
          }}
          className={itemClass(activeTab === 'assistant')}
        >
          <MessageSquarePlus className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          <span className="truncate">Chat</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('workspace')}
          className={itemClass(activeTab === 'workspace')}
        >
          <Layers className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          <span className="truncate">Workspace</span>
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
          onClick={() => onNavigate('my-files')}
          className={itemClass(activeTab === 'my-files')}
        >
          <HardDrive className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          <span className="truncate">VEX Drive</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('vex-pro')}
          className={itemClass(activeTab === 'vex-pro')}
        >
          <Crown className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          <span className="truncate">VEX Pro</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('video-3d')}
          className={itemClass(activeTab === 'video-3d')}
        >
          <Clapperboard className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          <span className="truncate">3D Video</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('html-studio')}
          className={itemClass(activeTab === 'html-studio')}
        >
          <Globe className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          <span className="truncate">Studio</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('prompt-engineer')}
          className={itemClass(activeTab === 'prompt-engineer')}
        >
          <Wand2 className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          <span className="truncate">Prompts</span>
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
