const slug = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 72);

/**
 * Whether a stored name is the catalog's English one, which the MCP fills in
 * when it gets none. Catalog ids are slugs of the English names and never
 * change (scripts/exercises), so the ref tells without loading that catalog.
 * An id can end in a variant number its name does not show ("sit-up-v2").
 */
export function isDefaultName(ref: string, name: string): boolean {
  if (!ref.startsWith('c:')) return false;
  const id = ref.slice(2);
  const base = slug(name);
  return base === id || base === id.replace(/-v?\d+$/, '');
}

/**
 * The name to show for an exercise: the catalog's, in the reader's language,
 * unless the session gives it a name of its own.
 */
export function exerciseName(
  ref: string | null | undefined,
  stored: string | null | undefined,
  known: string | null | undefined,
): string {
  if (!stored) return known ?? '';
  return ref && known && isDefaultName(ref, stored) ? known : stored;
}
