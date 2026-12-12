import React from 'react';
import {Menu, Moon, Settings, Sun, WifiOff} from 'lucide-react';
import {useOnlineStatus} from '../hooks/usePWA';
import type {ThemeMode} from '../services/settings';
import type {NavSection} from './Sidebar';

interface HeaderProps {
  activeSection: NavSection;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  onOpenMobileMenu: () => void;
}

const SECTION_TITLES: Record<NavSection, string> = {
  dashboard: 'Dashboard',
  workspace: 'Image to Text',
  batch: 'Batch OCR',
  history: 'History',
  settings: 'Settings',
  about: 'About',
};

export const Header: React.FC<HeaderProps> = ({
  activeSection,
  theme,
  onToggleTheme,
  onOpenSettings,
  onOpenMobileMenu,
}) => {
  const isOnline = useOnlineStatus();

  return (
    <header className="sticky top-0 z-20 h-16 bg-slate-50/90 dark:bg-slate-950/90 backdrop-blur border-b border-slate-200/80 dark:border-slate-800/80 px-5 sm:px-8 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800"
        >
          <Menu className="w-5 h-5" />
        </button>

        <h1 className="font-display text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100 truncate">
          {SECTION_TITLES[activeSection]}
        </h1>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {!isOnline && (
          <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400 whitespace-nowrap mr-1">
            <WifiOff className="w-3.5 h-3.5" />
            <span>Offline Mode</span>
          </span>
        )}

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={
            theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'
          }
          className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-4 h-4 text-amber-400" />
              <span className="hidden sm:inline">Light</span>
            </>
          ) : (
            <>
              <Moon className="w-4 h-4 text-slate-600" />
              <span className="hidden sm:inline">Dark</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Open OCR Settings"
          className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          <Settings className="w-4 h-4" />
          <span className="hidden sm:inline">Settings</span>
        </button>
      </div>
    </header>
  );
};
