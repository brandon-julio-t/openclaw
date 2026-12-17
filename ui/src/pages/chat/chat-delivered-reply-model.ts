import { readSessionMessageIdentity } from "@openclaw/gateway-client/browser";
import { asNullableRecord as asRecord } from "@openclaw/normalization-core/record-coerce";
import { normalizeOptionalString } from "@openclaw/normalization-core/string-coerce";
import { isTranscriptArtifactProvider } from "../../../../packages/agent-core/src/harness/session/transcript-model.js";
import { isOpenClawDeliveryMirrorAssistantMessage } from "../../../../src/shared/transcript-only-openclaw-assistant.js";
import type { ChatItem, MessageGroup } from "../../lib/chat/chat-types.ts";
import { extractToolMessageRefs } from "./tool-stream-identity.ts";

type SendingModels = {
  byToolCall: Map<string, string>;
  /** Null when a run used several models, so its sender is unknown. */
  byRun: Map<string, string | null>;
};

export function attributeDeliveredReplyModels(
  items: Array<ChatItem | MessageGroup>,
  history: readonly unknown[],
): Array<ChatItem | MessageGroup> {
  let models: SendingModels | undefined;
  for (const item of items) {
    if (item.kind !== "group" || item.role !== "assistant") {
      continue;
    }
    for (const { message } of item.messages) {
      const delivery = asRecord(asRecord(message)?.openclawDeliveryMirror);
      if (
        !isOpenClawDeliveryMirrorAssistantMessage(message) ||
        (delivery && delivery.kind !== "message-tool-source-reply")
      ) {
        continue;
      }
      models ??= readSendingModels(history);
      // Web chat replies have no channel source turn, so their copy records only the run.
      const toolCallId = normalizeOptionalString(delivery?.toolCallId);
      const runId = readSessionMessageIdentity(message)?.runId;
      item.deliveredReplyModel =
        (toolCallId && models.byToolCall.get(toolCallId)) ||
        (runId && models.byRun.get(runId)) ||
        item.deliveredReplyModel;
    }
  }
  return items;
}

function readSendingModels(history: readonly unknown[]): SendingModels {
  const models: SendingModels = { byToolCall: new Map(), byRun: new Map() };
  for (const message of history) {
    const record = asRecord(message);
    const model = normalizeOptionalString(record?.model);
    if (record?.role !== "assistant" || !model || isTranscriptArtifactProvider(record.provider)) {
      continue;
    }
    for (const { id } of extractToolMessageRefs(message)) {
      models.byToolCall.set(id, model);
    }
    const runId = readSessionMessageIdentity(message)?.runId;
    if (runId) {
      const known = models.byRun.get(runId);
      models.byRun.set(runId, known === undefined || known === model ? model : null);
    }
  }
  return models;
}
