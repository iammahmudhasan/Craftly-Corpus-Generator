/** "Chrome on Android", so a member can tell devices and passkeys apart. The server has the same words (_shared/device_name.ts). */
export function deviceName(userAgent: string): string {
  const os = /iPhone|iPad/.test(userAgent) ? 'iPhone or iPad' : /Android/.test(userAgent) ? 'Android' : /Windows/.test(userAgent) ? 'Windows' : /Mac OS X/.test(userAgent) ? 'Mac' : /CrOS/.test(userAgent) ? 'Chromebook' : /Linux/.test(userAgent) ? 'Linux' : 'this device';
  const browser = /Edg\//.test(userAgent) ? 'Edge' : /SamsungBrowser/.test(userAgent) ? 'Samsung Internet' : /Firefox\//.test(userAgent) ? 'Firefox' : /Chrome\/|CriOS/.test(userAgent) ? 'Chrome' : /Safari\//.test(userAgent) ? 'Safari' : 'Browser';
  return `${browser} on ${os}`;
}

const DEVICE_KEY = 'craftly.push.device';

/**
 * A name this browser made up for itself: the server replaces its earlier notification registration instead of
 * ringing twice, and knows a device it has seen before. Null when the browser keeps nothing.
 */
export function deviceId(): string | null {
  try {
    const known = window.localStorage.getItem(DEVICE_KEY);
    if (known) return known;
    const id = crypto.randomUUID();
    window.localStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return null;
  }
}
