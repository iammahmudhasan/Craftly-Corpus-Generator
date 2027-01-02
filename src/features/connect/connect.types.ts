export type AppScope = 'workspace:read' | 'workspace:write' | 'team:manage';

/** What an app says when it sends a member here (OAuth 2.1). */
export interface ConnectQuery {
  client: string;
  redirect: string;
  scope: string;
  challenge: string;
  method: string;
  state: string | null;
}

/**
 * Where the code goes: to a company we know, to a program on the own device, or to any other website. Only the first
 * is a name we vouch for (private.app_place_of).
 */
export type AppPlace = 'known' | 'computer' | 'website';

/** What the server makes of it. */
export interface ConnectOffer {
  /** Ours for a company we know, the host of any other website, else what the program calls itself. */
  app: string;
  /** What it calls itself, which nobody has checked. */
  says: string;
  place: AppPlace;
  scopes: AppScope[];
  /** The connection ends by itself after so many days. */
  days: number;
}

export interface ConnectedApp {
  id: string;
  app: string;
  place: AppPlace;
  scopes: AppScope[];
  connectedAt: string;
  usedAt: string;
  endsAt: string;
  /** The last things it changed, newest first. */
  done: { what: string; at: string }[];
}

export interface GuideStep {
  text: string;
  /** Something to copy. */
  copy?: string;
  /** Something to press, which opens the app. */
  open?: { label: string; href: string };
}

export interface ConnectGuide {
  id: string;
  label: string;
  steps: GuideStep[];
  note?: string;
}
