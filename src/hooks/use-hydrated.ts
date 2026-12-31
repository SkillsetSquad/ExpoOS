import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/** False in server HTML and during hydration, so forms stay disabled until React can handle them. */
export function useHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  );
}
