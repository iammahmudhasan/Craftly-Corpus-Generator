import {
  inspectCaseToolReasoning,
  validateCaseToolReasoning,
} from '../../lib/r12Reasoning';
import { validateRepoExecutionGrounding, type OrderedToolCallPair } from '../../lib/r12RepoGrounding';
import {
  BENCHMARK_MARKERS_REGEX,
  R12_VALID_LANGUAGES,
  R12_VALID_ROLES,
  R12_VALID_TASKS,
  SAFE_ID_REGEX,
} from './r12.constants';
import { checkPii } from './r12.textModel';
import { validateRepoEditDebugLoop, validateStandardToolCall } from './r12.toolModel';
import type { R12MutableCounters } from './r12.types';

export type CaseMessages = {
  task: string;
  language: string;
  messages: Record<string, unknown>[];
  proseSegments: string[];
  toolCallsById: Map<string, { name: string; arguments: Record<string, unknown> }>;
  toolResults: Array<{ id: string; content: string }>;
  lastAssistantText: string;
};

/** The first checks on one case: its task, language and difficulty, then every message and tool call. */
export function readCaseMessages(
  cid: string,
  c: Record<string, unknown>,
  ctx: {
    counters: R12MutableCounters;
    declaredTools: Set<string>;
    members: Map<string, Uint8Array>;
    requireToolReasoning: boolean;
    requireRepoGrounding: boolean;
  }
): CaseMessages | { error: string } {
  const { counters, declaredTools, members, requireToolReasoning, requireRepoGrounding } = ctx;
  const error = (why: string) => ({ error: why });
  const task = typeof c.task === 'string' ? c.task.trim() : '';
  if (!R12_VALID_TASKS.has(task)) return error(`Case ${cid}: invalid task "${task}"`);
  counters.tasks[task] = (counters.tasks[task] ?? 0) + 1;

  const language = typeof c.language === 'string' ? c.language.trim() : '';
  if (!R12_VALID_LANGUAGES.has(language)) return error(`Case ${cid}: language must be "en", "bn", or "mixed"`);
  counters.languages[language] = (counters.languages[language] ?? 0) + 1;

  const difficulty = c.difficulty;
  if (typeof difficulty !== 'number' || !Number.isInteger(difficulty) || difficulty < 1 || difficulty > 5) {
    return error(`Case ${cid}: difficulty must be an integer between 1 and 5`);
  }
  const dKey = String(difficulty);
  counters.difficulties[dKey] = (counters.difficulties[dKey] ?? 0) + 1;

  if (c.variant_of !== null && c.variant_of !== undefined) {
    if (typeof c.variant_of !== 'string' || !SAFE_ID_REGEX.test(c.variant_of.trim()) || c.variant_of.trim() === cid) {
      return error(`Case ${cid}: variant_of must be null or another valid case_id`);
    }
  }
  if (!Array.isArray(c.messages) || c.messages.length === 0) {
    return error(`Case ${cid}: messages must be a non-empty array`);
  }

  const proseSegments: string[] = [];
  let hasToolCall = false;
  let hasToolFailureMsg = false;
  let hasRepoAgentTool = false;
  const toolCallsById = new Map<string, { name: string; arguments: Record<string, unknown> }>();
  const toolResults: Array<{ id: string; content: string }> = [];
  const orderedCallEvents: Array<{ name: string; content: string }> = [];
  const orderedCallPairs: OrderedToolCallPair[] = [];
  let lastAssistantText = '';

  for (let mi = 0; mi < c.messages.length; mi++) {
    const m = c.messages[mi] as Record<string, unknown>;
    if (!m || typeof m !== 'object' || !R12_VALID_ROLES.has(String(m.role || ''))) {
      return error(`Case ${cid}: invalid message role at index ${mi}`);
    }
    if (typeof m.content !== 'string' && !(m.role === 'assistant' && Array.isArray(m.tool_calls))) {
      return error(`Case ${cid}: message ${mi} missing content string`);
    }
    if (typeof m.content === 'string') {
      const piiErr = checkPii(m.content, `Case ${cid} message[${mi}]`);
      if (piiErr) return error(piiErr);
      if (BENCHMARK_MARKERS_REGEX.test(m.content)) return error(`Case ${cid}: benchmark source reference forbidden`);
      if (m.role === 'user' || m.role === 'assistant') {
        proseSegments.push(m.content);
        if (m.role === 'assistant' && m.content.trim()) lastAssistantText = m.content;
      } else if (m.role === 'system' && m.content.trim()) {
        counters.uniqueSystemPrompts.add(m.content.trim().slice(0, 80));
      }
      if (m.role === 'tool' && /(error|failed|exception|timeout|retry|not found|not_found|blocked|unavailable)/i.test(m.content)) {
        hasToolFailureMsg = true;
      }
    }
    if (m.reasoning_content !== undefined && m.reasoning_content !== null) {
      if (typeof m.reasoning_content !== 'string') return error(`Case ${cid}: message ${mi} reasoning_content must be a string`);
      const rcPiiErr = checkPii(m.reasoning_content, `Case ${cid} message[${mi}].reasoning_content`);
      if (rcPiiErr) return error(rcPiiErr);
      if (BENCHMARK_MARKERS_REGEX.test(m.reasoning_content)) return error(`Case ${cid}: benchmark source reference forbidden`);
      if (m.role === 'assistant') proseSegments.push(m.reasoning_content);
    }
    if (m.tool_calls !== undefined) {
      if (!Array.isArray(m.tool_calls)) return error(`Case ${cid}: message ${mi} tool_calls must be an array`);
      for (const tc of m.tool_calls as Record<string, unknown>[]) {
        if (!tc || typeof tc !== 'object' || typeof tc.id !== 'string' || typeof tc.name !== 'string') {
          return error(`Case ${cid}: invalid tool_call entry in message ${mi}`);
        }
        const toolErr = validateStandardToolCall(cid, tc.name, tc.arguments, declaredTools);
        if (toolErr) return error(toolErr);
        toolCallsById.set(tc.id, { name: tc.name, arguments: tc.arguments as Record<string, unknown> });
        if (tc.name === 'repo.search' || tc.name === 'file.read' || tc.name === 'file.edit' || tc.name === 'shell.run') {
          hasRepoAgentTool = true;
        }
        hasToolCall = true;
      }
    }
    if (m.role === 'tool') {
      if (typeof m.tool_call_id !== 'string' || !m.tool_call_id.trim()) {
        return error(`Case ${cid}: tool message ${mi} missing tool_call_id`);
      }
      if (typeof m.content === 'string') {
        toolResults.push({ id: m.tool_call_id.trim(), content: m.content });
        const matchedTc = toolCallsById.get(m.tool_call_id.trim());
        if (matchedTc) {
          orderedCallEvents.push({ name: matchedTc.name, content: m.content });
          orderedCallPairs.push({ name: matchedTc.name, arguments: matchedTc.arguments, resultContent: m.content });
        }
      }
    }
  }

  if (hasRepoAgentTool) counters.repoAgentCases += 1;
  const repoLoopErr = validateRepoEditDebugLoop(cid, task, orderedCallEvents);
  if (repoLoopErr) return error(repoLoopErr);

  const repoGround = validateRepoExecutionGrounding(cid, task, orderedCallPairs, members);
  if (repoGround.isGrounded) counters.repoGroundedCases += 1;
  if (requireRepoGrounding && repoGround.error) return error(repoGround.error);

  const caseReasoning = inspectCaseToolReasoning(c.messages);
  counters.totalToolTurns += caseReasoning.turnCount;
  counters.reasonedToolTurns += caseReasoning.reasonedTurnCount;
  if (caseReasoning.reasonedTurnCount > 0) counters.toolReasoningCases += 1;
  if (requireToolReasoning) {
    const reasoningErr = validateCaseToolReasoning(cid, task, caseReasoning);
    if (reasoningErr) return error(reasoningErr);
  }

  const convTurns = c.messages.filter(
    (m) => (m as Record<string, unknown>).role === 'user' || (m as Record<string, unknown>).role === 'assistant'
  ).length;
  if (task === 'conversation.multiturn' && convTurns >= 10) counters.multiturn10Plus += 1;
  if (task === 'tools.chain') {
    if (!hasToolCall) return error(`Case ${cid}: task "tools.chain" must include tool_calls`);
    counters.toolsChainCount += 1;
    if (hasToolFailureMsg) counters.toolsWithRecovery += 1;
  }

  return { task, language, messages: c.messages as Record<string, unknown>[], proseSegments, toolCallsById, toolResults, lastAssistantText };
}
