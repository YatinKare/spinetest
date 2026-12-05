import type { Assessment } from "./assessment";

/** Prefer the next entry in history, or the previous one when deleting the oldest. */
export function selectionAfterDeletion(
  before: readonly Assessment[], remaining: readonly Assessment[], selectedId: string,
): string | null {
  if (remaining.some((item) => item.id === selectedId)) return selectedId;
  const index = Math.max(0, before.findIndex((item) => item.id === selectedId));
  return remaining[Math.min(index, remaining.length - 1)]?.id ?? null;
}
