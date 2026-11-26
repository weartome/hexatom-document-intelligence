import { useEffect, useRef } from 'react';

export interface KeyboardShortcutBinding {
  id: string;
  label: string;
  keysDisplay: string;
  description: string;
  match: (e: KeyboardEvent) => boolean;
  allowInInput?: boolean;
  action: () => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * Reusable keyboard shortcut manager for workbench actions.
 * Keeps latest callbacks via ref so listeners never rebind on every keystroke.
 */
export function useKeyboardShortcuts(
  bindings: KeyboardShortcutBinding[],
  enabled = true
): void {
  const bindingsRef = useRef(bindings);
  bindingsRef.current = bindings;

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const inInput = isEditableElement(e.target);

      for (const binding of bindingsRef.current) {
        if (!binding.allowInInput && inInput) continue;
        if (binding.match(e)) {
          e.preventDefault();
          binding.action();
          return;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled]);
}
