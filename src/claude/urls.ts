/* claude.ai page addresses the extension opens or matches (not API endpoints). */

export const CLAUDE_ORIGIN = 'https://claude.ai';
/** chrome.tabs.query pattern for claude.ai tabs */
export const CLAUDE_TABS = 'https://claude.ai/*';
export const CLAUDE_NEW_CHAT = `${CLAUDE_ORIGIN}/new`;
export const CLAUDE_LOGIN = `${CLAUDE_ORIGIN}/login`;
/** Claude's own Settings → Usage page */
export const CLAUDE_USAGE_PAGE = `${CLAUDE_ORIGIN}/settings/usage`;

/** A link to an artifact already present in a conversation. */
export const CLAUDE_ARTIFACT_LINK = /^https:\/\/claude\.ai\/(?:artifact|public\/artifacts)\/[A-Za-z0-9_-]+(?:[?#].*)?$/;
