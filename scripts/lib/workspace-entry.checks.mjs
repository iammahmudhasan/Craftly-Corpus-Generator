/**
 * Source checks for where people land and where the notifications switch lives:
 * a fresh sign-in or sign-up opens Home, and one notifications switch sits at the top of Notifications.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(p, 'utf8');

export function runWorkspaceEntryChecks() {
  const ctrl = read('src/features/workspace/workspace.controller.ts');
  assert.match(ctrl, /sawSignedOutRef/, 'sign-in must reset the section');
  assert.match(ctrl, /sawSignedOutRef\.current && !isPasswordRecovery[\s\S]{0,120}handleSelectSection\('home'\)/);

  const notifications = read('src/features/workspace/sections/NotificationsSection.tsx');
  const card = notifications.indexOf('<NotificationsOptInCard isAdmin={isAdmin} />');
  assert.ok(card > 0, 'Notifications page shows the notifications switch');
  assert.ok(card < notifications.indexOf('divide-y divide-zinc-100'), 'card comes before the feed');

  // One switch for every push: no topic picker; admins are told about the admin alerts they get too.
  const cardSrc = read('src/features/workspace/components/NotificationsOptInCard.tsx');
  assert.match(cardSrc, /if \(permission === 'granted'\) await push\.enable\(\)/, 'the switch also turns on Web Push');
  assert.equal((cardSrc.match(/Turn on notifications/g) ?? []).length >= 1, true);
  assert.match(cardSrc, /isAdmin \? \[\.\.\.EVERYONE, \.\.\.ADMINS_ALSO\]/);
  assert.doesNotMatch(cardSrc, /topics/);
  // An Allow switch, and a test offered once per device: after a test arrives it is not shown again.
  assert.match(cardSrc, /role="switch"/);
  assert.match(cardSrc, /on && !push\.tested &&/);
  const pushCtrl = read('src/features/workspace/promptPush.controller.ts');
  assert.match(pushCtrl, /if \(res\.ok\) \{\s*writePushTestDone\(\);/);
  // The subscription is refreshed on every visit and after the push service rotates it, so no retest is needed.
  assert.match(read('src/features/workspace/components/PromptUpdateWatcher.tsx'), /usePromptPush\(permission, true\)/);
  assert.match(read('public/prompt-sw.js'), /pushsubscriptionchange/);
  // The small notification icon has an alpha channel (PNG colour type 6); without one phones show a square.
  assert.match(read('public/prompt-sw.js'), /badge: '\/craftly-badge\.png'/);
  assert.equal(fs.readFileSync('public/craftly-badge.png')[25], 6);
  // Admin pushes go to every device of an admin account, whatever it subscribed for.
  const subs = read('supabase/functions/prompt-push/subscriptions.ts');
  const forUsers = subs.slice(subs.indexOf('export async function loadSubscriptionsForUsers'));
  assert.doesNotMatch(forUsers, /topics/);

  // The switch never stays off in silence: it says where the browser hides the question and follows the answer.
  assert.match(cardSrc, /allowSteps\(browser\)/);
  assert.match(cardSrc, /setAsk\(permission === 'default' \? 'closed' : 'idle'\)/);
  assert.match(read('src/features/workspace/promptNotify.controller.ts'), /permissions\?\.query\(\{ name: 'notifications' \}\)/);

  // One registration per browser: asked once at a time, and the server drops the browser's earlier ones.
  const pushSrc = read('src/features/workspace/promptPush.service.ts');
  assert.match(pushSrc, /subscribing \?\?= subscribeOnce\(\)/);
  assert.match(pushSrc, /p_device_id: deviceId\(\)/);
  assert.match(read('supabase/migrations/20261222220000_one_push_per_device.sql'), /DELETE FROM public\.push_subscriptions s\s+WHERE s\.user_id = v_uid AND s\.id <> v_id/);
  // The workspace has one address. Every name Vercel gives it, the old one and the one of each deploy, only sends people on.
  // Vercel's "/:path*" does not match the home page here, so "/" has a rule of its own.
  const { redirects } = JSON.parse(read('vercel.json'));
  assert.deepEqual(redirects.map((r) => r.source), ['/', '/:path*']);
  for (const old of redirects) {
    const hosts = new RegExp(`^${old.has[0].value}$`);
    assert.ok(old.permanent && old.destination.startsWith('https://workspace.craftlyrobot.com/'));
    assert.deepEqual(['craftly-corpus-generator.vercel.app', 'craftly-corpus-generator-git-main-x.vercel.app', 'craftly-corpus-generator-4f2k.vercel.app', 'workspace.craftlyrobot.com', 'vercel.app.craftlyrobot.com'].map((h) => hosts.test(h)), [true, true, true, false, false]);
  }

  // The opt-in is no longer buried in the collapsed release-notes panel.
  assert.doesNotMatch(read('src/features/workspace/components/PromptUpdateNotice.tsx'), /PromptNotifyToggle|NotificationsOptInCard/);

  // Bell dots in both navs until the device answers; one event keeps every copy in step.
  assert.match(read('src/features/workspace/components/mobile/MobileTopBar.tsx'), /askAlerts/);
  assert.match(read('src/components/WorkspaceSidebar.tsx'), /askAlerts/);
  // Signing out is on the profile page, on phones and desktops alike, never in the sidebar.
  assert.doesNotMatch(read('src/components/WorkspaceSidebar.tsx'), /onSignOut|LogOut/);
  assert.match(read('src/components/AccountProfileSection.tsx'), /<SignOutCard /);
  assert.match(read('src/features/workspace/components/mobile/ProfileHubSection.tsx'), /<SignOutCard /);
  assert.match(read('src/features/workspace/promptNotify.controller.ts'), /dispatchEvent\(new Event\(PERMISSION_EVENT\)\)/);
}
