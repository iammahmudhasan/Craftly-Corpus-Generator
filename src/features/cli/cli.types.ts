import type { CliApiKey } from '../../types/database';

export type CliKeyAction =
  | 'cli_keys_create'
  | 'cli_keys_copy'
  | 'cli_keys_revoke'
  | 'cli_keys_delete';

export interface CliGuideStep {
  id: string;
  num: string;
  title: string;
  description: string;
  code: string;
}

export interface CliNetworkDeps {
  fetchWithNetworkRetry: typeof import('../../lib/networkRetry').fetchWithNetworkRetry;
  formatNetworkAwareError: typeof import('../../lib/networkRetry').formatNetworkAwareError;
  runQueryWithRetry: typeof import('../../lib/networkRetry').runQueryWithRetry;
}

export interface PostCliKeysActionOptions {
  retries?: number;
  fallbackError: string;
  fetchWithNetworkRetry: CliNetworkDeps['fetchWithNetworkRetry'];
}

export type CliKeyActionResult<T> = T & { error?: string };

export interface CliKeysFetchState {
  keys: CliApiKey[];
}

export type CliKeyScope = 'admin' | 'upload';

/** One tab of the command guide: a short intro and its commands. */
export interface CliGuideTab {
  id: string;
  label: string;
  intro?: string;
  steps: CliGuideStep[];
}
