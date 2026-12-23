/** Texts somebody uses often. They stay on this device: the server never sees what is written in chats. */
export const MAX_REPLIES = 50;
const FIRST = ['On my way.', 'Got it, thank you.', 'I am in a meeting. I will write back later.'];
const keyOf = (userId: string) => `craftly-quick-replies-${userId}`;

export function loadReplies(userId: string): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(keyOf(userId)) ?? 'null');
    if (Array.isArray(saved)) return saved.filter((t): t is string => typeof t === 'string' && t.trim() !== '').slice(0, MAX_REPLIES);
  } catch {
    // Not readable: begin with the first ones.
  }
  return FIRST;
}
export function saveReplies(userId: string, replies: string[]): void {
  try {
    localStorage.setItem(keyOf(userId), JSON.stringify(replies.slice(0, MAX_REPLIES)));
  } catch {
    // Full or closed: they last until the page is closed.
  }
}
