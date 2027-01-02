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

/** What the server makes of it. */
export interface ConnectOffer {
  app: string;
  onComputer: boolean;
  scopes: AppScope[];
  /** The connection ends by itself after so many days. */
  days: number;
}

export interface ConnectedApp {
  id: string;
  app: string;
  onComputer: boolean;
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
}

export interface ConnectGuide {
  id: string;
  label: string;
  steps: GuideStep[];
  note?: string;
}
