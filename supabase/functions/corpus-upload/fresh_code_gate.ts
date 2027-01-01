import { freshCodeRefusal } from '../_shared/fresh_code.ts';
import type { RouteContext } from './route_context.ts';
import { jsonResponse } from './upload_http.ts';

/** Everybody's: a key works for months without a code, so making or reading one needs it. */
const KEY_ACTIONS = ['cli_keys_create', 'cli_keys_copy'];
/** An admin's: what they delete is gone for good. */
const DELETE_ACTIONS = ['delete', 'task_delete', 'audit_reference_delete', 'discard_staged_uploads', 'cleanup_orphaned_storage'];

/** Asks for a code again before the actions that cannot be taken back. An API key has no second step and is not asked. */
export async function freshCodeGate({ req, action, caller, supabaseAdmin }: RouteContext): Promise<Response | null> {
  if (caller.authMethod !== 'jwt') return null;
  const deletes = DELETE_ACTIONS.includes(action) || (action === 'audit_reference' && req.method === 'DELETE');
  // Who may not do it at all hears that from the action itself.
  if (!KEY_ACTIONS.includes(action) && !(deletes && caller.isAdmin)) return null;
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  const refusal = await freshCodeRefusal(supabaseAdmin, caller.userId, token);
  return refusal && jsonResponse({ code: refusal.code, error: refusal.error }, refusal.status);
}
