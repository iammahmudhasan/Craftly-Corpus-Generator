/**
 * Unique realtime channel name for one subscription.
 *
 * supabase-js returns the existing channel when a topic is reused, and removeChannel() is
 * async, so re-subscribing under a fixed name in the same tick (e.g. an effect cleanup
 * followed by its re-run) gets the channel that is still leaving, and live updates stop.
 */
export function uniqueRealtimeChannelName(base: string): string {
  return `${base}_${Math.random().toString(36).slice(2, 10)}`;
}
