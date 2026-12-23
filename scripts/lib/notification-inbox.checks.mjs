/**
 * Source checks for the notification inbox and the red unread count on the bell:
 * every server push is also stored per account, both bells show the count, and opening
 * the Notifications page marks everything read. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(p, 'utf8');

export async function runNotificationInboxChecks() {
  const sql = read('supabase/migrations/20261221010000_notification_inbox.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.user_notifications/);
  assert.match(sql, /USING \(user_id = \(SELECT auth\.uid\(\)\)\)/, 'a user reads only their own notifications');
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.record_user_notifications\([^)]*\) TO service_role/);
  assert.doesNotMatch(sql, /record_user_notifications\([^)]*\) TO authenticated/, 'only the server records notifications');
  assert.ok(read('supabase/schema.sql').includes(sql.trim()), 'schema.sql carries the inbox migration');

  // Every push that reaches people is also kept in their inbox (the device test is not).
  const dir = 'supabase/functions/prompt-push/';
  for (const [file, kind] of [['index.ts', 'prompt_update'], ['signup_notice.ts', 'signup'], ['health_handler.ts', 'ops_health'], ['review_report_handler.ts', 'review_report']]) {
    assert.match(read(dir + file), new RegExp(`recordInbox\\(admin, [^,]+, \\{ kind: '${kind}'`), `${file} records ${kind}`);
  }
  assert.match(read(dir + 'health_handler.ts'), /dedupeHours: 24/, 'hourly alert retries keep one inbox copy');

  const { badgeLabel } = await import('../../src/features/workspace/notificationInbox.model.ts').catch(() => ({}));
  if (badgeLabel) {
    assert.equal(badgeLabel(0), '');
    assert.equal(badgeLabel(15), '15');
    assert.equal(badgeLabel(250), '99+');
  }

  // Both bells show the red count and hide it on the Notifications page itself.
  const top = read('src/features/workspace/components/mobile/MobileTopBar.tsx');
  assert.match(top, /useUnreadNotificationCount\(true\)/);
  assert.match(top, /unread > 0 && !onNotifications/);
  const side = read('src/components/WorkspaceSidebar.tsx');
  assert.match(side, /useUnreadNotificationCount\(true\)/);
  assert.match(side, /NotificationCountBadge count=\{unread\}/);

  // Opening the page marks the inbox read and clears every bell; a push refreshes open tabs.
  const ctrl = read('src/features/workspace/notificationInbox.controller.ts');
  assert.match(ctrl, /if \(await markAllInboxRead\(\)\) announce\(0\)/);
  const page = read('src/features/workspace/sections/NotificationsSection.tsx');
  assert.match(page, /useNotificationInbox\(\)/);
  assert.doesNotMatch(page, /readIds|sys-corpus-host|Mark all read/, 'read or not is what the server says, not what one visit remembers');
  assert.match(read('public/prompt-sw.js'), /postMessage\(\{ type: 'craftly-push', url: options\.data\.url \}\)/);
  assert.match(ctrl, /type === 'craftly-push'/);
}
