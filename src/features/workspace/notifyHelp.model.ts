/** Words for someone whose browser did not turn notifications on. Pure, by user agent. */
export type BrowserKind = 'in-app' | 'ios' | 'android-samsung' | 'android' | 'edge' | 'firefox' | 'safari' | 'chrome';

export const PUSH_SERVICE_REFUSED =
  'The browser allowed notifications, but its notification service refused this device. In Brave, turn on Settings → Privacy → Use Google services for push messaging. Otherwise leave private or guest mode, or switch off a VPN or ad blocker, and try again.';

export function browserKind(ua: string): BrowserKind {
  if (/FBAN|FBAV|FB_IAB|Instagram|Messenger|Line\/|; wv\)/i.test(ua)) return 'in-app';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/SamsungBrowser/i.test(ua)) return 'android-samsung';
  if (/Android/i.test(ua)) return 'android';
  if (/Edg\//i.test(ua)) return 'edge';
  if (/Firefox/i.test(ua)) return 'firefox';
  if (/Safari/i.test(ua) && !/Chrom(e|ium)/i.test(ua)) return 'safari';
  return 'chrome';
}

export function unsupportedHelp(kind: BrowserKind): string {
  if (kind === 'in-app') return 'This page is open inside another app, such as Messenger or Facebook. Open workspace.craftlyrobot.com in Chrome (on iPhone, in Safari) and turn notifications on there.';
  if (kind === 'ios') return 'On iPhone or iPad, add this site to your Home Screen (Share → Add to Home Screen) and open it from there.';
  return 'Open the site in the latest Chrome, Edge or Firefox, in a normal window, not a private one.';
}

/** How to allow notifications by hand. */
export function allowSteps(kind: BrowserKind): string[] {
  switch (kind) {
    case 'android':
      return ['Tap the icon to the left of the web address.', 'Tap Permissions, then Notifications, and turn it on.', 'If it is missing: phone Settings → Apps → Chrome → Notifications → on.'];
    case 'android-samsung':
      return ['Open the browser menu → Settings → Sites and downloads → Notifications.', 'Turn on workspace.craftlyrobot.com.'];
    case 'ios':
      return ['Open iPhone Settings → Notifications → Craftly.', 'Turn on Allow Notifications.'];
    case 'safari':
      return ['Open Safari → Settings → Websites → Notifications.', 'Set workspace.craftlyrobot.com to Allow.'];
    case 'firefox':
      return ['Click the lock or the message icon to the left of the web address.', 'Remove the block on Send notifications, or press Allow.'];
    default:
      return ['Click the icon to the left of the web address at the top.', 'Set Notifications to Allow. A crossed-out bell in the address bar opens the same choice.', 'If alerts still do not show, allow the browser under Windows Settings → System → Notifications (on a Mac: System Settings → Notifications).'];
  }
}
