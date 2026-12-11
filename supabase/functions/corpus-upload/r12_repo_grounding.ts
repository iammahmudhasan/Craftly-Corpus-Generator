/**
 * Validates that code.debug `file.read` / `file.edit` trajectories match real packed files under `programs/<cid>/`.
 */

const textDecoder = new TextDecoder('utf-8', { fatal: false });

export interface OrderedToolCallPair {
  name: string;
  arguments: Record<string, unknown>;
  resultContent: string;
}

function normRelPath(raw: unknown): string {
  return String(raw ?? '')
    .replace(/\\/g, '/')
    .trim()
    .replace(/^(?:\.\/)+/, '');
}

function isToolErrorOutput(content: string): boolean {
  const trimmed = content.trim();
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      if (obj && typeof obj === 'object' && 'error' in obj && obj.error) return true;
    } catch {
      // ignore non-JSON output
    }
  }
  return /(?:not_found|target_not_found|ambiguous_target|invalid_path|already_exists|no such file)/i.test(trimmed);
}

export function validateRepoExecutionGrounding(
  cid: string,
  task: string,
  orderedPairs: OrderedToolCallPair[],
  members: Map<string, Uint8Array>
): { error: string | null; isGrounded: boolean } {
  if (task !== 'code.debug' && task !== 'code.write') return { error: null, isGrounded: false };

  const muts = orderedPairs.filter((p) => p.name === 'file.edit' || p.name === 'file.write');
  if (muts.length === 0) return { error: null, isGrounded: false };

  const progPrefix = `programs/${cid}/`;
  const exPrefix = `exhibits/${cid}/`;
  const progTexts = new Map<string, string>();
  const exPaths = new Set<string>();

  for (const [k, bytes] of members.entries()) {
    if (k.startsWith(progPrefix)) {
      progTexts.set(
        k.slice(progPrefix.length),
        textDecoder.decode(bytes).replace(/\r\n/g, '\n').replace(/\r/g, '\n')
      );
    } else if (k.startsWith(exPrefix)) {
      exPaths.add(k.slice(exPrefix.length));
    }
  }

  for (const p of orderedPairs) {
    if (p.name !== 'file.read' || isToolErrorOutput(p.resultContent)) continue;
    const rel = normRelPath(p.arguments.path);
    if (!rel) continue;
    if (!progTexts.has(rel) && !exPaths.has(rel)) {
      return {
        error: `Case ${cid}: file.read path "${rel}" does not exist in programs/${cid}/ or exhibits/${cid}/`,
        isGrounded: false,
      };
    }
  }

  const lastOpByFile = new Map<string, { kind: 'edit' | 'write'; value: string }>();
  for (const p of muts) {
    if (isToolErrorOutput(p.resultContent)) continue;
    const rel = normRelPath(p.arguments.path);
    if (!rel || !progTexts.has(rel)) {
      return {
        error: `Case ${cid}: ${p.name} target file "${rel}" is missing from programs/${cid}/`,
        isGrounded: false,
      };
    }
    if (p.name === 'file.edit') {
      const replacement = String(p.arguments.replacement ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      if (replacement) {
        lastOpByFile.set(rel, { kind: 'edit', value: replacement });
      }
    } else {
      const content = String(p.arguments.content ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      lastOpByFile.set(rel, { kind: 'write', value: content });
    }
  }

  for (const [rel, op] of lastOpByFile.entries()) {
    const packed = progTexts.get(rel) ?? '';
    if (op.kind === 'write') {
      if (packed !== op.value) {
        return {
          error: `Case ${cid}: file.write content for "${rel}" does not match packed programs/${cid}/${rel}`,
          isGrounded: false,
        };
      }
    } else if (op.value && !packed.includes(op.value)) {
      return {
        error: `Case ${cid}: file.edit replacement for "${rel}" does not match packed programs/${cid}/${rel}`,
        isGrounded: false,
      };
    }
  }

  return { error: null, isGrounded: lastOpByFile.size > 0 };
}
