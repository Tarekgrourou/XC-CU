/* Claude's ids (organizations, conversations, messages) are UUIDs. One pattern for every reader:
 * the injected script, RPC decoding, routes and the org lookup. No imports: the page-world
 * bundle inlines it. */

/** The UUID pattern without anchors, for building larger patterns (routes, endpoint URLs). */
export const UUID_SOURCE = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

const UUID_RE = new RegExp(`^${UUID_SOURCE}$`, 'i');

export function isUuid(s: unknown): s is string {
  return typeof s === 'string' && UUID_RE.test(s);
}
