import { r2HealthCheck } from '../_shared/r2_store.ts';
import { handleArchiveLinks } from './archive_links_handler.ts';
import { handleOffloadArchivesToR2 } from './r2_offload.ts';
import { type RouteContext } from './route_context.ts';
import { handleDiscardStagedUploads, handleRecoverStagedUploads } from './staged_recovery_handler.ts';
import { finalizeForRecovery } from './status_adapters.ts';
import { jsonResponse } from './upload_http.ts';

export async function handleR2Health(ctx: RouteContext): Promise<Response> {
  const { req, caller } = ctx;
  if (req.method !== 'POST') {
    return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
  }
  if (!caller.isAdmin) {
    return jsonResponse({ error: 'Forbidden: R2 health check requires admin role.' }, 403);
  }
  return jsonResponse(await r2HealthCheck('https://craftly-corpus-generator.vercel.app'), 200);
}

export async function handleOffloadArchives(ctx: RouteContext): Promise<Response> {
  const { req, caller, supabaseAdmin } = ctx;
  if (req.method !== 'POST') {
    return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
  }
  if (!caller.isAdmin) {
    return jsonResponse({ error: 'Forbidden: moving archives to R2 requires admin role.' }, 403);
  }
  let body: Record<string, unknown> = {};
  try {
    const text = (await req.text()).trim();
    if (text) body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }
  return jsonResponse(await handleOffloadArchivesToR2(supabaseAdmin, body, false), 200);
}

export async function handleArchiveLinksRoute(ctx: RouteContext): Promise<Response> {
  const { req, caller, supabaseAdmin } = ctx;
  if (req.method !== 'POST') {
    return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
  }
  let body: Record<string, unknown> = {};
  try {
    const text = (await req.text()).trim();
    if (text) body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }
  const links = await handleArchiveLinks(supabaseAdmin, caller, body);
  return jsonResponse(links.body, links.status);
}

export async function handleRecoverStaged(ctx: RouteContext): Promise<Response> {
  const { req, caller, supabaseAdmin } = ctx;
  if (req.method !== 'POST') {
    return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
  }
  if (!caller.isAdmin) {
    return jsonResponse({ error: 'Forbidden: staged upload recovery requires admin role.' }, 403);
  }
  let body: Record<string, unknown> = {};
  try {
    const text = (await req.text()).trim();
    if (text) body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }
  return jsonResponse(await handleRecoverStagedUploads(supabaseAdmin, finalizeForRecovery(supabaseAdmin), body, false), 200);
}

export async function handleDiscardStaged(ctx: RouteContext): Promise<Response> {
  const { req, caller, supabaseAdmin } = ctx;
  if (req.method !== 'POST') {
    return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
  }
  if (!caller.isAdmin) {
    return jsonResponse({ error: 'Forbidden: discarding staged uploads requires admin role.' }, 403);
  }
  let body: Record<string, unknown> = {};
  try {
    const text = (await req.text()).trim();
    if (text) body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }
  return jsonResponse(await handleDiscardStagedUploads(supabaseAdmin, body), 200);
}
