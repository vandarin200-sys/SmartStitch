import React, {useState} from 'react';
import {
  Download,
  FileText,
  History,
  Info,
  Layers,
  LayoutDashboard,
  Settings,
  X,
} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWA';

export type NavSection =
  | 'dashboard'
  | 'workspace'
  | 'batch'
  | 'history'
  | 'settings'
  | 'about';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  historyCount: number;
  batchCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{className?: string}>;
}[] = [
  {id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard},
  {id: 'workspace', label: 'Image to Text', icon: FileText},
  {id: 'batch', label: 'Batch OCR', icon: Layers},
  {id: 'history', label: 'History', icon: History},
  {id: 'settings', label: 'Settings', icon: Settings},
  {id: 'about', label: 'About', icon: Info},
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  onSelectSection,
  historyCount,
  batchCount,
  mobileOpen,
  onCloseMobile,
}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIosModal, setShowIosModal] = useState(false);

  const handleNavClick = (id: NavSection) => {
    onSelectSection(id);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white dark:bg-slate-900 border-r border-slate-200/80 dark:border-slate-800/80">
      {/* Brand Lockup */}
      <div className="flex items-center justify-between px-5 h-16 shrink-0">
        <button
          type="button"
          onClick={() => handleNavClick('dashboard')}
          className="flex items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 rounded-lg"
        >
          <img
            src={`${import.meta.env.BASE_URL}icon.svg`}
            alt="VAN OCR logo"
            className="w-7 h-7 rounded-lg shrink-0"
          />
          <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            VAN OCR
          </span>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation Links */}
      <nav aria-label="Primary" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          const count =
            item.id === 'history'
              ? historyCount
              : item.id === 'batch'
                ? batchCount
                : 0;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-sm transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                active
                  ? 'bg-indigo-50 text-indigo-800 font-semibold dark:bg-indigo-950/60 dark:text-indigo-300'
                  : 'text-slate-600 font-medium dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-indigo-700 dark:text-indigo-400' : ''
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {count > 0 && (
                <span
                  className={`text-xs font-mono tabular-nums shrink-0 ml-2 ${
                    active
                      ? 'text-indigo-700 dark:text-indigo-300'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Quiet Bottom Footer */}
      <div className="p-4 border-t border-slate-100 dark:border-slate-800/80 space-y-3 shrink-0">
        {!isInstalled && (isInstallable || isIOS) && (
          <button
            type="button"
            onClick={() => {
              if (isInstallable) {
                void install();
              } else {
                setShowIosModal(true);
              }
            }}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Install Offline App</span>
          </button>
        )}

        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed px-1">
          Serverless OCR with automatic local fallback. Pick Local mode in Settings for fully offline processing.
        </p>
      </div>

      {showIosModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Install VAN OCR on iOS
            </h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              1. Tap the <strong>Share</strong> icon in Safari.
              <br />
              2. Scroll down and select <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIosModal(false)}
              className="mt-4 w-full py-2 px-4 rounded-lg text-sm font-medium bg-indigo-700 text-white hover:bg-indigo-800 transition-colors"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-60 shrink-0 h-screen sticky top-0">
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative w-68 max-w-[82vw] h-full z-50">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
};
