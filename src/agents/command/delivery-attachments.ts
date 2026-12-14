import {
  appendReplyMediaFailures,
  copyReplyPayloadMetadata,
  getReplyPayloadMetadata,
  setReplyPayloadMetadata,
  stripReplyMediaFailureFallback,
  type ReplyPayload,
  type ReplyMediaFailure,
} from "../../auto-reply/reply-payload.js";
import {
  createStructuredOutboundPayloadPlan,
  projectOutboundPayloadPlanForOutbound,
} from "../../infra/outbound/payloads.js";
import {
  resolveSendableOutboundReplyParts,
  type OutboundPayloadPlan,
} from "../../infra/outbound/reply-payload-parts.js";
import { normalizeMediaReferenceForComparison } from "../../media/media-reference-comparison.js";
import type { AgentCommandDeliveryStatus } from "./delivery-result.js";

function anonymousWarnings(failures: ReplyMediaFailure[]) {
  return failures.map(({ code, kind }, index) => ({
    code,
    kind,
    label: `Attachment ${index + 1}`,
  }));
}

export function reconcileMediaFailures(
  payload: ReplyPayload,
  sent: Set<string>,
  sentTexts: Set<string>,
  deliveredWarnings: Set<ReplyMediaFailure>,
) {
  const metadata = getReplyPayloadMetadata(payload);
  const failures = metadata?.assistantMediaFailures;
  if (!failures?.length) {
    return payload;
  }
  const remaining = failures.filter((failure) => {
    const source = metadata?.assistantMediaFailureSources?.get(failure);
    return !source || !sent.has(normalizeMediaReferenceForComparison(source));
  });
  const text = stripReplyMediaFailureFallback(payload.text, failures);
  const publicText = appendReplyMediaFailures(text, anonymousWarnings(failures));
  const sentWithWarning =
    (payload.text && sentTexts.has(payload.text.trim())) ||
    (publicText && sentTexts.has(publicText.trim()));
  if (sentWithWarning) {
    for (const failure of failures) {
      deliveredWarnings.add(failure);
    }
  }
  const duplicate = sentWithWarning || (text && sentTexts.has(text.trim()));
  if (!duplicate && remaining.length === failures.length) {
    return payload;
  }
  return setReplyPayloadMetadata(
    copyReplyPayloadMetadata(payload, {
      ...payload,
      text: appendReplyMediaFailures(duplicate ? undefined : text, remaining),
    }),
    { assistantMediaFailures: remaining },
  );
}

type Plan = OutboundPayloadPlan[];

export function prepareCommandAttachments(
  plan: Plan,
  externalDelivery: boolean,
  deliveredWarnings: Set<ReplyMediaFailure>,
) {
  const rejected: number[] = [];
  const dispatched: number[] = [];
  const prepared: Plan = [];
  const outbound: Plan = [];
  for (const entry of plan) {
    const { payload } = entry;
    const metadata = getReplyPayloadMetadata(payload);
    const failures = externalDelivery ? metadata?.assistantMediaFailures : undefined;
    if (!failures?.length) {
      dispatched.push(prepared.length);
      prepared.push(entry);
      outbound.push(entry);
      continue;
    }
    const text = stripReplyMediaFailureFallback(payload.text, failures);
    const content = setReplyPayloadMetadata(
      copyReplyPayloadMetadata(payload, {
        ...payload,
        text: text === metadata?.responsePrefix ? undefined : text,
      }),
      { assistantMediaFailures: undefined, assistantMediaFailureSources: undefined },
    );
    const [part] = createStructuredOutboundPayloadPlan([content]);
    const warnings = anonymousWarnings(
      failures.filter((failure) => !deliveredWarnings.has(failure)),
    );
    const [dispatch] = warnings.length
      ? createStructuredOutboundPayloadPlan([
          { ...content, text: appendReplyMediaFailures(content.text, warnings) },
        ])
      : [part];
    if (dispatch) {
      dispatched.push(prepared.length);
      outbound.push(dispatch);
    }
    if (part) {
      prepared.push(part);
    }
    for (const failure of failures) {
      rejected.push(prepared.length);
      const failed = setReplyPayloadMetadata(
        { text: "", isError: true },
        { assistantMediaFailures: [failure] },
      );
      prepared.push({
        sourceIndex: entry.sourceIndex,
        payload: failed,
        parts: resolveSendableOutboundReplyParts(failed),
        hasPresentation: false,
        hasInteractive: false,
        hasChannelData: false,
      });
    }
  }
  return {
    prepared,
    payloads: projectOutboundPayloadPlanForOutbound(outbound),
    rejected,
    dispatched,
  };
}

export const attachmentError = "Attachment failed validation";

export function attachmentFailureStatus(
  plan: ReturnType<typeof prepareCommandAttachments>,
  transport?: AgentCommandDeliveryStatus,
): AgentCommandDeliveryStatus {
  const outcomes: NonNullable<AgentCommandDeliveryStatus["payloadOutcomes"]> = [];
  let accepted = 0;
  for (const outcome of transport?.payloadOutcomes ?? []) {
    const index = plan.dispatched[outcome.index] ?? outcome.index;
    if (plan.rejected.includes(index)) {
      continue;
    }
    if (outcome.status === "sent") {
      accepted += outcome.resultCount;
    }
    outcomes.push({ ...outcome, index });
  }
  if (!plan.dispatched.some((index) => plan.rejected.includes(index))) {
    accepted = transport?.resultCount ?? accepted;
  }
  for (const index of plan.rejected) {
    outcomes.push({
      index,
      status: "failed",
      error: attachmentError,
      stage: "unknown",
      sentBeforeError: false,
    });
  }
  outcomes.sort((a, b) => a.index - b.index);
  return {
    requested: true,
    attempted: transport?.attempted ?? false,
    status: accepted ? "partial_failed" : "failed",
    succeeded: accepted ? "partial" : false,
    error: true,
    errorMessage: transport?.errorMessage ?? attachmentError,
    reason: transport?.error ? transport.reason : "attachment_preflight_failed",
    ...(accepted ? { resultCount: accepted, sentBeforeError: true } : {}),
    payloadOutcomes: outcomes,
  };
}
