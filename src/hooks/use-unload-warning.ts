'use client';
import { useEffect } from 'react';

/** Makes the browser ask before a reload or closed tab throws away unsaved input. */
export function useUnloadWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const warn = (unload: BeforeUnloadEvent) => unload.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [active]);
}
