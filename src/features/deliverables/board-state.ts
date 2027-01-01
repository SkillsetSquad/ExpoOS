export type Progress<T extends string = string> = { completed: string; status: T };

export function hasCompletedCount(value: string) {
  return value.trim() !== '';
}

export function reconcileProgress<T extends string>(
  base: Progress<T>,
  draft: Progress<T>,
  current: Progress<T>
) {
  const changed = base.completed !== current.completed || base.status !== current.status;
  const dirty = base.completed !== draft.completed || base.status !== draft.status;
  return { changed, conflict: changed && dirty };
}

export function requestForFile(
  previous: { fingerprint: string; id: string } | null,
  fingerprint: string,
  newId: () => string
) {
  return previous?.fingerprint === fingerprint ? previous : { fingerprint, id: newId() };
}
