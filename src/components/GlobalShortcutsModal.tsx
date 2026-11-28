import React, { useEffect } from 'react';
import { Keyboard, X } from 'lucide-react';

export interface GlobalShortcutItem {
  id: string;
  scope: 'Global' | 'Workbench';
  label: string;
  keysDisplay: string;
  description: string;
}

interface Props {
  open: boolean;
  enabled: boolean;
  shortcuts: GlobalShortcutItem[];
  onToggleEnabled: (next: boolean) => void;
  onClose: () => void;
}

export const GlobalShortcutsModal: React.FC<Props> = ({
  open,
  enabled,
  shortcuts,
  onToggleEnabled,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const globalItems = shortcuts.filter((s) => s.scope === 'Global');
  const workbenchItems = shortcuts.filter((s) => s.scope === 'Workbench');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="global-shortcuts-title"
      data-testid="global-shortcuts-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
    >
      <div className="w-full max-w-2xl rounded-md bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] shadow-xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[#E0E3DC] dark:border-[#2D322E]">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
            <h2
              id="global-shortcuts-title"
              className="text-sm font-semibold text-[#181B18] dark:text-[#ECEEEB]"
            >
              Global Keyboard Shortcut Manager
            </h2>
          </div>
          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs text-[#525A54] dark:text-[#9CA59E] cursor-pointer">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => onToggleEnabled(e.target.checked)}
                data-testid="global-shortcuts-enabled-toggle"
                className="accent-[#1B5E3F]"
              />
              <span>{enabled ? 'Enabled' : 'Paused'}</span>
            </label>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close keyboard shortcuts modal"
              className="h-8 w-8 inline-flex items-center justify-center rounded-sm text-[#525A54] hover:text-[#181B18] dark:hover:text-[#ECEEEB] hover:bg-[#F1F2EE] dark:hover:bg-[#222623]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5 max-h-[75dvh] overflow-y-auto">
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-[#525A54] dark:text-[#9CA59E]">
              Application-Wide Shortcuts
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {globalItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start justify-between gap-3 p-3 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E]"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-medium text-[#181B18] dark:text-[#ECEEEB]">
                      {item.label}
                    </div>
                    <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                      {item.description}
                    </div>
                  </div>
                  <kbd className="shrink-0 px-2 py-1 text-[10.5px] font-mono rounded-xs bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] text-[#181B18] dark:text-[#ECEEEB]">
                    {item.keysDisplay}
                  </kbd>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-[#525A54] dark:text-[#9CA59E]">
              Converter Workbench Shortcuts
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {workbenchItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start justify-between gap-3 p-3 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E]"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-medium text-[#181B18] dark:text-[#ECEEEB]">
                      {item.label}
                    </div>
                    <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                      {item.description}
                    </div>
                  </div>
                  <kbd className="shrink-0 px-2 py-1 text-[10.5px] font-mono rounded-xs bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] text-[#181B18] dark:text-[#ECEEEB]">
                    {item.keysDisplay}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] flex items-center justify-between text-[11px] text-[#525A54] dark:text-[#9CA59E]">
          <span>Use Cmd instead of Ctrl on macOS.</span>
          <span>Press Esc to dismiss</span>
        </div>
      </div>
    </div>
  );
};
