/**
 * "N indexed of M known": the index holds chats it has seen (chat-list syncs, chats you
 * opened, backfill); "known" adds chats you've messaged since install (the dashboard's
 * "Chats messaged"). Once a full backfill has reached the end of the account's chat list,
 * that list is the authority: tracked chats missing from it were deleted and no longer count.
 */
export function indexCoverage(recordIds: string[], trackedChatIds: string[], backfillTotal: number | null) {
  const indexed = recordIds.length;
  if (backfillTotal !== null) {
    const known = Math.max(backfillTotal, indexed);
    return { indexed, known, complete: indexed >= known, totalKnown: true };
  }
  const known = new Set([...recordIds, ...trackedChatIds]).size;
  return { indexed, known, complete: false, totalKnown: false };
}

/**
 * The header line. "All chats" only when a backfill reached the end of the list and the index
 * holds at least that many; "190 of 253 indexed" when the total is known; otherwise no total is
 * claimed ("190 indexed", or "190 of at least 195" when chats you messaged aren't indexed yet).
 */
export function coverageLabel(c: ReturnType<typeof indexCoverage>): string {
  if (c.complete) return `${c.indexed} indexed — all chats`;
  if (c.totalKnown) return `${c.indexed} of ${c.known} indexed`;
  if (c.known > c.indexed) return `${c.indexed} of at least ${c.known} indexed`;
  return `${c.indexed} indexed`;
}
