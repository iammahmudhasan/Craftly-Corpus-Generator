import { EX_BRACKET_REGEX, R12_STANDARD_TOOLS, TOOL_FAIL_REGEX } from './r12.constants';

/** Collects custom tool names declared on manifest.json. */
export function extractDeclaredTools(manifest: Record<string, unknown>): Set<string> {
  const out = new Set<string>();
  for (const key of ['tools', 'declared_tools', 'custom_tools']) {
    const raw = manifest[key];
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const k of Object.keys(raw as Record<string, unknown>)) {
        if (k.trim()) out.add(k.trim());
      }
    } else if (Array.isArray(raw)) {
      for (const item of raw) {
        if (typeof item === 'string' && item.trim()) out.add(item.trim());
        else if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).name === 'string') {
          const n = String((item as Record<string, unknown>).name).trim();
          if (n) out.add(n);
        }
      }
    }
  }
  return out;
}

/** Extracts numeric candidates from scalar, object, or Bangla/Western numeral strings. */
export function extractNumericCandidates(val: unknown): number[] {
  if (typeof val === 'number') return Number.isFinite(val) ? [val] : [];
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    const rec = val as Record<string, unknown>;
    for (const k of ['value', 'answer', 'total', 'result', 'amount', 'expected']) {
      if (k in rec) {
        const inner = extractNumericCandidates(rec[k]);
        if (inner.length > 0) return inner;
      }
    }
    return [];
  }
  if (typeof val !== 'string') return [];
  const bnMap = '০১২৩৪৫৬৭৮৯';
  const cleaned = val
    .replace(EX_BRACKET_REGEX, ' ')
    .replace(/[\u09E6-\u09EF]/g, (ch) => String(bnMap.indexOf(ch)))
    .replace(/,/g, '')
    .trim();
  if (!cleaned) return [];
  if (/^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(cleaned)) {
    const direct = Number(cleaned);
    return Number.isFinite(direct) ? [direct] : [];
  }
  const matches = cleaned.match(/[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g);
  if (!matches) return [];
  return matches.map((m) => Number(m)).filter((n) => Number.isFinite(n));
}

/** Validates tool declaration and required arguments for a single tool call. */
export function validateStandardToolCall(
  cid: string,
  name: string,
  args: unknown,
  declaredTools: Set<string>
): string | null {
  if (!R12_STANDARD_TOOLS.has(name) && !declaredTools.has(name)) {
    return `Case ${cid}: undeclared tool "${name}" (use standard web.search/web.fetch/doc.read/doc.write/python.run/calc or declare in manifest.json)`;
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return `Case ${cid}: tool "${name}" arguments must be a JSON object`;
  }
  const a = args as Record<string, unknown>;
  if ((name === 'web.search' || name === 'search') && (typeof a.query !== 'string' || !a.query.trim())) {
    return `Case ${cid}: ${name} requires string "query"`;
  }
  if (name === 'web.fetch' && (typeof a.url !== 'string' || !a.url.trim())) {
    return `Case ${cid}: web.fetch requires string "url"`;
  }
  if (name === 'doc.read' && (typeof a.exhibit_id !== 'string' || !a.exhibit_id.trim())) {
    return `Case ${cid}: doc.read requires string "exhibit_id"`;
  }
  if (
    name === 'read' &&
    (typeof a.doc_id !== 'string' || !a.doc_id.trim()) &&
    (typeof a.exhibit_id !== 'string' || !a.exhibit_id.trim())
  ) {
    return `Case ${cid}: read requires string "doc_id" or "exhibit_id"`;
  }
  if (name === 'python.run') {
    if (typeof a.code !== 'string' || !a.code.trim()) {
      return `Case ${cid}: python.run requires non-empty string "code"`;
    }
    if (/^\s*(?:python3?|pytest|pip3?)\s+/i.test(a.code)) {
      return `Case ${cid}: python.run expects Python source code, not a shell command — use shell.run or import unittest`;
    }
    if (/cwd\s*=\s*['"]programs\//.test(a.code)) {
      return `Case ${cid}: python.run must not hardcode cwd="programs/..." (runs inside the case directory directly)`;
    }
    if (/\{cid\}/.test(a.code) && !/\bcid\s*=/.test(a.code)) {
      return `Case ${cid}: python.run contains unexpanded "{cid}" placeholder without defining cid`;
    }
  }
  if (name === 'calc' && (typeof a.expression !== 'string' || !a.expression.trim())) {
    return `Case ${cid}: calc requires string "expression"`;
  }
  return null;
}

/** Detects whether a tool output payload represents an error/non-zero exit. */
export function isToolResultFailure(content: string): boolean {
  try {
    const parsed = JSON.parse(content);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const rec = parsed as Record<string, unknown>;
      if (typeof rec.exit_code === 'number') return rec.exit_code !== 0;
      if ('error' in rec && rec.error) return true;
      if (rec.valid === false) return true;
    }
  } catch {
    // plain text fallback
  }
  const hasExplicitNonZero =
    /\bexit(?:_?code)?[_\s=:]+[1-9]/i.test(content) ||
    /\bFAILED\s*\(/i.test(content) ||
    /Traceback\s*\(most recent call last\)/i.test(content);
  if (
    !hasExplicitNonZero &&
    (/\bexit(?:_?code)?[_\s=:]+0\b/i.test(content) ||
      /(?:^|\r?\n)OK(?:\s*\(exit(?:_?code)?[_\s=:]+0\))?\s*$/m.test(content))
  ) {
    return false;
  }
  return TOOL_FAIL_REGEX.test(content);
}

/** Verifies code.debug traces reproduce a failure before file.edit and re-run tests after. */
export function validateRepoEditDebugLoop(
  cid: string,
  task: string,
  callEvents: Array<{ name: string; content: string }>
): string | null {
  if (task !== 'code.debug') return null;
  const firstEditIdx = callEvents.findIndex((e) => e.name === 'file.edit');
  if (firstEditIdx === -1) return null;
  const lastEditIdx = callEvents.map((e) => e.name).lastIndexOf('file.edit');
  const hadPreEditFailure = callEvents
    .slice(0, firstEditIdx)
    .some((e) => (e.name === 'shell.run' || e.name === 'python.run') && isToolResultFailure(e.content));
  if (!hadPreEditFailure) {
    return `Case ${cid}: code.debug with file.edit must first run shell.run/python.run showing the failing test/error before editing`;
  }
  const hadPostEditPass = callEvents
    .slice(lastEditIdx + 1)
    .some((e) => (e.name === 'shell.run' || e.name === 'python.run') && !isToolResultFailure(e.content) && e.content.trim().length > 0);
  if (!hadPostEditPass) {
    return `Case ${cid}: code.debug with file.edit must re-run shell.run/python.run after the final edit and confirm passing tests`;
  }
  return null;
}

/** Validates JSON answers against simple structural check.schema definitions. */
export function validateSimpleJsonSchema(value: unknown, schema: Record<string, unknown>, path = '$'): string | null {
  const expectedType = schema.type;
  if (typeof expectedType === 'string') {
    if (expectedType === 'object' && (typeof value !== 'object' || value === null || Array.isArray(value))) {
      return `${path} expected object`;
    }
    if (expectedType === 'array' && !Array.isArray(value)) return `${path} expected array`;
    if (expectedType === 'string' && typeof value !== 'string') return `${path} expected string`;
    if (expectedType === 'number' && typeof value !== 'number') return `${path} expected number`;
    if (expectedType === 'integer' && (typeof value !== 'number' || !Number.isInteger(value))) {
      return `${path} expected integer`;
    }
    if (expectedType === 'boolean' && typeof value !== 'boolean') return `${path} expected boolean`;
  }

  if (Array.isArray(schema.enum) && !schema.enum.some((e) => JSON.stringify(e) === JSON.stringify(value))) {
    return `${path} value not in enum`;
  }

  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const rec = value as Record<string, unknown>;
    if (Array.isArray(schema.required)) {
      for (const reqKey of schema.required) {
        if (typeof reqKey === 'string' && !(reqKey in rec)) {
          return `${path}.${reqKey} missing required field`;
        }
      }
    }
    if (schema.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties)) {
      const props = schema.properties as Record<string, Record<string, unknown>>;
      for (const [k, propSchema] of Object.entries(props)) {
        if (k in rec && propSchema && typeof propSchema === 'object') {
          const err = validateSimpleJsonSchema(rec[k], propSchema, `${path}.${k}`);
          if (err) return err;
        }
      }
    }
  }

  if (Array.isArray(value) && schema.items && typeof schema.items === 'object' && !Array.isArray(schema.items)) {
    const itemSchema = schema.items as Record<string, unknown>;
    for (let idx = 0; idx < value.length; idx++) {
      const err = validateSimpleJsonSchema(value[idx], itemSchema, `${path}[${idx}]`);
      if (err) return err;
    }
  }

  return null;
}

/** Strips single matching batch wrapper folder around manifest.json if present. */
export function unwrapR12ArchiveMembers(rawMembers: Map<string, Uint8Array>): {
  members: Map<string, Uint8Array>;
  wrapperPrefix: string | null;
} {
  if (rawMembers.has('manifest.json') || rawMembers.has('MANIFEST.json')) {
    return { members: rawMembers, wrapperPrefix: null };
  }
  const topCandidates = Array.from(rawMembers.keys()).filter((k) => k.endsWith('/manifest.json'));
  if (topCandidates.length === 1) {
    const prefix = topCandidates[0].slice(0, -'manifest.json'.length);
    const allMatch = Array.from(rawMembers.keys()).every((k) => k.startsWith(prefix));
    if (allMatch) {
      const unwrapped = new Map<string, Uint8Array>();
      for (const [k, v] of rawMembers.entries()) {
        unwrapped.set(k.slice(prefix.length), v);
      }
      return { members: unwrapped, wrapperPrefix: prefix.replace(/\/+$/, '') };
    }
  }
  return { members: rawMembers, wrapperPrefix: null };
}
