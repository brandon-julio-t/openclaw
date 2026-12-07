import {
  embeddedAgentLog,
  formatErrorMessage,
  type EmbeddedRunAttemptParamsV2 as EmbeddedRunAttemptParams,
} from "openclaw/plugin-sdk/agent-harness-runtime";
import { SessionManager } from "openclaw/plugin-sdk/agent-sessions";
import {
  appendSessionTranscriptMessageByIdentity,
  publishSessionTranscriptUpdateByIdentity,
} from "openclaw/plugin-sdk/session-transcript-runtime";
import { codexCompactionContextUsage } from "./event-projector-usage.js";

const CONTEXT_COMPACTION_CUSTOM_TYPE = "openclaw.context-compaction";
// Codex keeps its compaction summary inside the native thread and does not return it.
const CODEX_COMPACTION_SUMMARY =
  "Codex compacted the earlier conversation in its own thread; that summary is not available here. Earlier messages remain in this session's history.";

export async function persistCodexContextCompactionActivity(params: {
  sessionTarget?: EmbeddedRunAttemptParams["sessionTarget"];
  config?: EmbeddedRunAttemptParams["config"];
  cwd?: string;
  runId?: string;
  provider?: string;
  model?: string;
  tokensAfter?: number;
  threadId: string;
  turnId: string;
  itemId: string;
  timestamp: number;
}): Promise<void> {
  const target = params.sessionTarget;
  if (!target?.sessionId || !target.sessionKey || !target.storePath) {
    return;
  }
  const activityId = `codex-context-compaction:${params.threadId}:${params.turnId}:${params.itemId}`;
  const itemMetadata = { itemId: params.itemId, ...(params.runId ? { runId: params.runId } : {}) };
  const message = {
    role: "custom" as const,
    customType: CONTEXT_COMPACTION_CUSTOM_TYPE,
    content: "Context compacted",
    display: true,
    excludeFromContext: true,
    provider: params.provider,
    model: params.model,
    usage: {
      contextUsage: codexCompactionContextUsage(params.tokensAfter),
    },
    details: {
      kind: "context_compaction",
      backend: "codex-app-server",
      threadId: params.threadId,
      turnId: params.turnId,
      itemId: params.itemId,
      ...(params.runId ? { runId: params.runId } : {}),
    },
    __openclaw: itemMetadata,
    timestamp: params.timestamp,
    idempotencyKey: activityId,
  };
  try {
    const appended = await appendSessionTranscriptMessageByIdentity({
      agentId: target.agentId,
      sessionId: target.sessionId,
      sessionKey: target.sessionKey,
      storePath: target.storePath,
      config: params.config,
      cwd: params.cwd,
      eventId: activityId,
      message,
    });
    if (!appended?.appended) {
      return;
    }
    await publishSessionTranscriptUpdateByIdentity({
      agentId: target.agentId,
      sessionId: target.sessionId,
      sessionKey: target.sessionKey,
      storePath: target.storePath,
      update: {
        message: appended.message,
        messageId: appended.messageId,
        ...(params.runId ? { runId: params.runId } : {}),
      },
    });
    // Mirror the native cut so OpenClaw's context reads stop here, as they do after its own
    // compaction, instead of reading the whole transcript once the session leaves Codex.
    if (!target.agentId) {
      return;
    }
    const mirror = await SessionManager.openBoundedAsync(
      {
        agentId: target.agentId,
        sessionId: target.sessionId,
        sessionKey: target.sessionKey,
        storePath: target.storePath,
      },
      { maxEvents: 1, maxBytes: 256 * 1024 },
    );
    await mirror.appendCompactionAsync(
      CODEX_COMPACTION_SUMMARY,
      appended.messageId,
      0,
      message.details,
      false,
      itemMetadata,
      params.tokensAfter,
    );
  } catch (error) {
    embeddedAgentLog.warn("failed to persist codex context compaction activity", {
      error: formatErrorMessage(error),
      itemId: params.itemId,
    });
  }
}
