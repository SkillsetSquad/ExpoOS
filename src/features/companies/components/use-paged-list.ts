import { useCallback, useEffect, useRef, useState } from 'react';
import type { PagedResult } from './types';

type Source<T> = (after?: string) => Promise<PagedResult<T>>;

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : 'Could not load. Try again.';

/**
 * A cursor-paged list. The first page loads whenever `fetchPage` changes, so memoize it;
 * `loadMore` appends the next one. An answer that a newer request has overtaken is dropped.
 * `items` is null until the first page arrives. Without a failure message, the error is the
 * server's own.
 */
export function usePagedList<T>(
  fetchPage: Source<T>,
  { load: loadFailure, more: moreFailure }: { load?: string; more?: string } = {}
) {
  // Both remember which source they came from, so a new source starts empty.
  const [page, setPage] = useState<PagedResult<T> & { source: Source<T> }>();
  const [failure, setFailure] = useState<{ source: Source<T>; message: string }>();
  const [loadingMore, setLoadingMore] = useState(false);
  const version = useRef(0);
  // The version a running "load more" belongs to, which stops a second click repeating it.
  const appending = useRef(-1);
  // The version of a running reload. Its first page will replace the cursor on show.
  const reloading = useRef(-1);

  const reload = useCallback(() => {
    const request = ++version.current;
    reloading.current = request;
    const settle = () => {
      if (reloading.current === request) reloading.current = -1;
    };
    return fetchPage().then(
      (result) => {
        settle();
        if (request !== version.current) return;
        setPage({ ...result, source: fetchPage });
        setFailure(undefined);
      },
      (error: unknown) => {
        settle();
        if (request === version.current)
          setFailure({ source: fetchPage, message: loadFailure ?? messageOf(error) });
      }
    );
  }, [fetchPage, loadFailure]);

  // Callers that finish saving after the source has changed must still load the current one.
  const latest = useRef(reload);
  useEffect(() => {
    latest.current = reload;
    void reload();
  }, [reload]);
  const reloadLatest = useCallback(() => latest.current(), []);

  const current = page?.source === fetchPage ? page : undefined;

  async function loadMore() {
    const after = current?.nextCursor;
    if (!after || appending.current === version.current) return;
    if (reloading.current === version.current) return;
    const request = version.current;
    appending.current = request;
    setLoadingMore(true);
    setFailure(undefined);
    try {
      const result = await fetchPage(after);
      if (request !== version.current) return;
      setPage(
        (previous) =>
          previous && {
            ...previous,
            items: [...previous.items, ...result.items],
            nextCursor: result.nextCursor
          }
      );
    } catch (error) {
      if (request === version.current)
        setFailure({ source: fetchPage, message: moreFailure ?? messageOf(error) });
    } finally {
      if (appending.current === request) {
        appending.current = -1;
        setLoadingMore(false);
      }
    }
  }

  /** Adds an item the server has just confirmed, without losing the loaded pages. */
  const prepend = (item: T) =>
    setPage((previous) => previous && { ...previous, items: [item, ...previous.items] });

  return {
    items: current?.items ?? null,
    nextCursor: current?.nextCursor,
    error: failure?.source === fetchPage ? failure.message : '',
    loadingMore,
    reload: reloadLatest,
    loadMore,
    prepend
  };
}
