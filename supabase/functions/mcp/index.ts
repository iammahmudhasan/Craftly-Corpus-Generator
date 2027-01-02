import { withEdgeErrorLog } from '../_shared/edge_errors.ts';
import { nearDatabase } from '../_shared/near_database.ts';
import { route } from './router.ts';

/**
 * mcp: Claude, ChatGPT and other assistants work in the workspace for a member who connected them
 * (docs/decisions/0086). `/mcp` speaks the Model Context Protocol; the other addresses are the OAuth 2.1 server
 * an app needs to be connected. The website passes all of them on, see vercel.json.
 */
Deno.serve(nearDatabase('mcp', withEdgeErrorLog('mcp', route)));
