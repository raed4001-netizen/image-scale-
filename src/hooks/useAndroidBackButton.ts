import { useEffect, useRef } from 'react';

interface BackHandlerEntry {
  id: number;
  priority: number;
  order: number;
  onBack: () => void;
}

const registry = new Map<number, BackHandlerEntry>();
let nextId = 1;
let listenerAttached = false;

function dispatchAndroidBack(event: Event) {
  if (registry.size === 0) return;

  let winner: BackHandlerEntry | null = null;
  for (const entry of registry.values()) {
    if (
      !winner ||
      entry.priority > winner.priority ||
      (entry.priority === winner.priority && entry.order > winner.order)
    ) {
      winner = entry;
    }
  }

  if (winner) {
    event.preventDefault();
    winner.onBack();
  }
}

function ensureGlobalListener() {
  if (listenerAttached || typeof window === 'undefined') return;
  window.addEventListener('scalemeter:android-back', dispatchAndroidBack);
  listenerAttached = true;
}

/**
 * Registers an Android hardware/gesture back-button handler.
 * When `scalemeter:android-back` fires from native MainActivity,
 * the highest-priority (and most recently registered) enabled handler runs
 * and cancels the default OS exit behavior.
 */
export function useAndroidBackHandler(
  enabled: boolean,
  onBack: () => void,
  priority = 0
) {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!enabled) return;
    ensureGlobalListener();
    const id = nextId++;
    registry.set(id, {
      id,
      priority,
      order: id,
      onBack: () => onBackRef.current(),
    });
    return () => {
      registry.delete(id);
    };
  }, [enabled, priority]);
}
