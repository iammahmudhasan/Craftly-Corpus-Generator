import { DONE_TEXT, SCOPE_TEXT } from './connect.constants';
import type { AppPlace, AppScope, ConnectedApp, ConnectOffer, ConnectQuery } from './connect.types';

const SCOPES = Object.keys(SCOPE_TEXT) as AppScope[];
const scopesOf = (raw: unknown): AppScope[] => SCOPES.filter((s) => Array.isArray(raw) && raw.includes(s));

/** What we do not know is the one with the warning. */
const placeOf = (raw: unknown): AppPlace => (raw === 'known' || raw === 'computer' ? raw : 'website');

/** null when this is no question of an app at all. */
export function readQuery(search: string): ConnectQuery | null {
  const q = new URLSearchParams(search);
  const client = q.get('client_id');
  const redirect = q.get('redirect_uri');
  if (!client || !redirect || q.get('response_type') !== 'code') return null;
  return { client, redirect, scope: q.get('scope') ?? '', challenge: q.get('code_challenge') ?? '', method: q.get('code_challenge_method') ?? '', state: q.get('state') };
}

/** What would run in this page instead of leaving it. The database refuses these already; here it would matter. */
const NEVER = ['javascript:', 'data:', 'vbscript:', 'blob:', 'file:', 'about:'];

/** Where the browser goes with the answer. `issuer` says who answers (RFC 9207), so an app cannot mix up two servers. */
export function answerAddress(q: ConnectQuery, answer: { code: string } | { error: string }, issuer: string): string {
  const url = new URL(q.redirect);
  if (NEVER.includes(url.protocol)) throw new Error('The app gave an address that cannot be used.');
  for (const [name, value] of Object.entries(answer)) url.searchParams.set(name, value);
  if (q.state !== null) url.searchParams.set('state', q.state);
  url.searchParams.set('iss', issuer);
  return url.href;
}

export const hostOf = (address: string): string => (URL.canParse(address) ? new URL(address).host : '');

export function toOffer(raw: Record<string, unknown>): ConnectOffer {
  return { app: String(raw.app ?? 'An app'), says: String(raw.says ?? ''), place: placeOf(raw.place), scopes: scopesOf(raw.scopes), days: Number(raw.days ?? 30) };
}

/** Deciding over others is never ticked beforehand, and for a website we do not know only what it cannot do without. */
export const firstChoice = (offer: ConnectOffer): AppScope[] => offer.scopes.filter((s) => s === 'workspace:read' || (s === 'workspace:write' && offer.place !== 'website'));

export function toConnectedApp(raw: Record<string, unknown>): ConnectedApp {
  const done = Array.isArray(raw.done) ? (raw.done as { tool: string; at: string }[]) : [];
  return {
    id: String(raw.id),
    app: String(raw.app ?? 'An app'),
    place: placeOf(raw.place),
    scopes: scopesOf(raw.scopes),
    connectedAt: String(raw.connected_at ?? ''),
    usedAt: String(raw.used_at ?? ''),
    endsAt: String(raw.ends_at ?? ''),
    done: done.map((d) => ({ what: DONE_TEXT[d.tool] ?? d.tool, at: d.at })),
  };
}

/** "Can see, do things for you and decide for your team". */
export function scopeLine(scopes: AppScope[]): string {
  const words = scopes.map((s) => SCOPE_TEXT[s].short);
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words.length ? `${words[0]} only` : 'Nothing';
}
