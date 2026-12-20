/**
 * Source checks for where people land and where prompt alerts live:
 * a fresh sign-in or sign-up opens Home, and the Web Push opt-in sits at the top of Notifications.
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
  const card = notifications.indexOf('<PromptNotifyCard />');
  assert.ok(card > 0, 'Notifications page shows the prompt-alerts card');
  assert.ok(card < notifications.indexOf('divide-y divide-zinc-100'), 'card comes before the feed');

  const cardSrc = read('src/features/workspace/components/PromptNotifyCard.tsx');
  assert.match(cardSrc, /notify\.enable\(\)\) === 'granted'\) await push\.enable\(\)/, 'Allow also turns on Web Push');
  assert.match(read('src/features/workspace/components/PromptNotifyToggle.tsx'), /Allow notifications/);

  // The opt-in is no longer buried in the collapsed release-notes panel.
  assert.doesNotMatch(read('src/features/workspace/components/PromptUpdateNotice.tsx'), /PromptNotifyToggle/);

  // Bell dots in both navs until the device answers; one event keeps every copy in step.
  assert.match(read('src/features/workspace/components/mobile/MobileTopBar.tsx'), /askAlerts/);
  assert.match(read('src/components/WorkspaceSidebar.tsx'), /askAlerts/);
  assert.match(read('src/features/workspace/promptNotify.controller.ts'), /dispatchEvent\(new Event\(PERMISSION_EVENT\)\)/);
}
