export function normalizedName(name: string) {
  return (
    name
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
      .trim() || name
  );
}

export function websiteDomain(website: string | null | undefined) {
  return website ? new URL(website).hostname.replace(/^www\./, '') : null;
}
