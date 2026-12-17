import { type authenticateCaller } from './caller_auth.ts';

/** Authenticated caller of corpus-upload (a JWT user or a CLI key). */
export type RouteCaller = Exclude<Awaited<ReturnType<typeof authenticateCaller>>, Response>;

/** What every action handler gets from the router in index.ts. */
export interface RouteContext {
  req: Request;
  url: URL;
  action: string;
  caller: RouteCaller;
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any;
  /** Fallback seed for CLI key encryption when CLI_KEY_ENCRYPTION_SECRET is unset. */
  serviceRoleKey: string;
  maxUploadBytes: number;
}
