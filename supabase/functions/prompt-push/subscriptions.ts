import type { StoredSubscription, sendPushToAll } from './push.ts';

const MAX_FAILURES = 5;

// deno-lint-ignore no-explicit-any
export type Admin = any;

export async function loadSubscriptions(admin: Admin, userId?: string): Promise<StoredSubscription[]> {
  const out: StoredSubscription[] = [];
  for (let from = 0; ; from += 1000) {
    let q = admin
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth, failure_count')
      .contains('topics', ['prompt_updates'])
      .order('created_at', { ascending: true })
      .range(from, from + 999);
    if (userId) q = q.eq('user_id', userId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as StoredSubscription[]));
    if (!data || data.length < 1000) return out;
  }
}

/** Records push results: clears dead endpoints, counts failures, marks successes. */
export async function applyOutcomes(
  admin: Admin,
  subs: StoredSubscription[],
  outcomes: Awaited<ReturnType<typeof sendPushToAll>>
): Promise<{ sent: number; removed: number; failed: number }> {
  const byId = new Map(subs.map((s) => [s.id, s]));
  const okIds: string[] = [];
  const removeIds: string[] = [];
  let failed = 0;
  for (const o of outcomes) {
    if (o.ok) {
      okIds.push(o.id);
      continue;
    }
    const nextFailures = (byId.get(o.id)?.failure_count ?? 0) + 1;
    if (o.gone || nextFailures >= MAX_FAILURES) {
      removeIds.push(o.id);
    } else {
      failed += 1;
      await admin
        .from('push_subscriptions')
        .update({ failure_count: nextFailures, last_error: (o.error ?? 'unknown').slice(0, 200), updated_at: new Date().toISOString() })
        .eq('id', o.id);
    }
  }
  if (okIds.length) {
    await admin
      .from('push_subscriptions')
      .update({ failure_count: 0, last_error: null, last_success_at: new Date().toISOString() })
      .in('id', okIds);
  }
  if (removeIds.length) await admin.from('push_subscriptions').delete().in('id', removeIds);
  return { sent: okIds.length, removed: removeIds.length, failed };
}


/** Every notification-enabled device of the given accounts, whatever topics they chose. */
export async function loadSubscriptionsForUsers(admin: Admin, userIds: string[]): Promise<StoredSubscription[]> {
  if (!userIds.length) return [];
  const { data, error } = await admin
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth, failure_count')
    .in('user_id', userIds)
    .order('created_at', { ascending: true })
    .limit(500);
  if (error) throw new Error(error.message);
  return (data ?? []) as StoredSubscription[];
}
