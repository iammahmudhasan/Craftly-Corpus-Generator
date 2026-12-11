/**
 * Grounded interleaved-reasoning evaluation & telemetry helpers for Edge corpus-upload worker.
 */

const TRIVIAL_FILLER_REGEX =
  /^(?:ok|okay|thinking\.{0,3}|let'?s\s+check|checking\.{0,3}|running\s+tool\.{0,3}|calling\s+tool\.{0,3}|analy[sz]ing\.{0,3})$/i;

export interface ToolReasoningEvaluation {
  turnCount: number;
  reasonedTurnCount: number;
  editTurnCount: number;
  reasonedEditTurnCount: number;
}

export function extractAssistantToolReasoning(msg: Record<string, unknown>): string {
  const rc = typeof msg.reasoning_content === 'string' ? msg.reasoning_content.trim() : '';
  if (rc) return rc;
  const content = typeof msg.content === 'string' ? msg.content.trim() : '';
  return content;
}

export function isSubstantiveToolReasoning(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 12) return false;
  if (TRIVIAL_FILLER_REGEX.test(trimmed)) return false;
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  return tokens.length >= 3;
}

export function inspectCaseToolReasoning(messages: unknown[]): ToolReasoningEvaluation {
  let turnCount = 0;
  let reasonedTurnCount = 0;
  let editTurnCount = 0;
  let reasonedEditTurnCount = 0;

  for (const raw of messages) {
    if (!raw || typeof raw !== 'object') continue;
    const msg = raw as Record<string, unknown>;
    if (msg.role !== 'assistant' || !Array.isArray(msg.tool_calls) || msg.tool_calls.length === 0) {
      continue;
    }
    turnCount += 1;
    const hasFileEdit = msg.tool_calls.some(
      (tc) => tc && typeof tc === 'object' && (tc as Record<string, unknown>).name === 'file.edit'
    );
    if (hasFileEdit) editTurnCount += 1;

    const reasoned = isSubstantiveToolReasoning(extractAssistantToolReasoning(msg));
    if (reasoned) {
      reasonedTurnCount += 1;
      if (hasFileEdit) reasonedEditTurnCount += 1;
    }
  }

  return { turnCount, reasonedTurnCount, editTurnCount, reasonedEditTurnCount };
}

export function validateCaseToolReasoning(
  cid: string,
  task: string,
  stats: ToolReasoningEvaluation
): string | null {
  if (task === 'code.debug' && stats.editTurnCount > 0 && stats.reasonedEditTurnCount === 0 && stats.reasonedTurnCount === 0) {
    return `Case ${cid}: code.debug with file.edit must include grounded diagnosis/reasoning in assistant content or reasoning_content before tool_calls`;
  }
  return null;
}

export function validateBatchToolReasoning(totalToolTurns: number, reasonedToolTurns: number): string | null {
  if (totalToolTurns >= 10 && reasonedToolTurns === 0) {
    return `Batch has ${totalToolTurns} assistant tool_call turns with 0 grounded reasoning traces; add concise hypothesis/diagnosis text in assistant content (or reasoning_content) before tool_calls`;
  }
  return null;
}
