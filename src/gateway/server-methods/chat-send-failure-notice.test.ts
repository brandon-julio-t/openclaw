import { isRecord } from "@openclaw/normalization-core/record-coerce";
import { expect, it, vi } from "vitest";
import { withinTest } from "../../../test/helpers/promise.js";
import { markAgentRunFailureReplyPayload } from "../../auto-reply/reply/agent-runner-failure-reply.js";
import { getRuntimeConfig } from "../../config/config.js";
import { loadSessionEntry } from "../../config/sessions/session-accessor.js";
import { emitAgentEvent } from "../../infra/agent-events.js";
import { heartbeatNotifications } from "../../infra/heartbeat-events.js";
import { initializeGlobalHookRunner } from "../../plugins/hook-runner-global.js";
import { createMockPluginRegistry } from "../../plugins/hooks.test-helpers.js";
import { getSessionControllerOperation } from "../../sessions/session-controller.js";
import { PROVIDER_CYBER_POLICY_NOTICE } from "../../shared/assistant-error-format.js";
import { startGatewayEventSubscriptions } from "../server-runtime-subscriptions.js";
import { createSubscriptionTestFixture } from "../server-runtime-subscriptions.test-support.js";
import { createTestProjection } from "../session-row-projection.read-fixture.test-support.js";
import {
  dispatchInboundMessageMock,
  gatewayReplyMock,
  installGatewayTestHooks,
} from "../test-helpers.js";
import { useBrowserFollowupFixture } from "./chat-send-pending-inputs.test-support.js";

installGatewayTestHooks();
const createFixture = useBrowserFollowupFixture();

const original = "Couldn't sign in to the AI service. Sign in again under Models.";
const rewritten = "目前無法回覆，請稍後再試。";

function notices(fixture: Awaited<ReturnType<typeof createFixture>>) {
  return fixture
    .readTranscript()
    .filter((event) => isRecord(event) && event.customType === "run-failed-before-reply");
}

it.for([
  { started: true, hook: "rewrite", eventSaved: true },
  { started: true, hook: "cancel", eventSaved: true },
  { started: false, hook: "rewrite", eventSaved: true },
  { started: false, hook: "cancel", eventSaved: true },
  { started: false, hook: "rewrite", eventSaved: false },
  { started: false, hook: "rewrite", eventSaved: true, policy: true },
])(
  "saves one failure notice after the reply hook settles (started=$started, hook=$hook, eventSaved=$eventSaved, policy=$policy)",
  async ({ started, hook, eventSaved, policy = false }, { signal }) => {
    const fixture = await createFixture({ active: false });
    const runId = `failure-${started}-${hook}-${eventSaved}-${policy}`;
    const notice = policy ? PROVIDER_CYBER_POLICY_NOTICE : original;
    fixture.params.idempotencyKey = runId;
    initializeGlobalHookRunner(
      createMockPluginRegistry([
        {
          hookName: "reply_payload_sending",
          handler: () =>
            hook === "rewrite" ? { payload: { isError: true, text: rewritten } } : { cancel: true },
        },
      ]),
    );
    using projection = await createTestProjection({ cfg: getRuntimeConfig(), modelCatalog: [] });
    const subscriptionParams = createSubscriptionTestFixture().createParams();
    const subscriptions = startGatewayEventSubscriptions({
      ...subscriptionParams,
      getSessionRowProjection: () => projection,
      broadcast: fixture.context.broadcast,
      broadcastToConnIds: fixture.context.broadcastToConnIds,
      nodeSendToSession: fixture.context.nodeSendToSession,
      chatRunState: fixture.context.chatRunState,
      agentRunSeq: fixture.context.agentRunSeq,
      toolEventRecipients: fixture.context.chatRunState.toolEventRecipients,
    });
    vi.mocked(fixture.context.addChatRun).mockImplementation((id, entry) => {
      fixture.context.chatRunState.registry.add(id, entry);
    });
    dispatchInboundMessageMock.mockReset();
    gatewayReplyMock.mockImplementation(async (_ctx, options) => {
      if (started) {
        options?.onAgentRunStart?.(runId);
        emitAgentEvent({ runId, stream: "lifecycle", data: { phase: "start" } });
      }
      getSessionControllerOperation(fixture.scope.sessionKey)!.freezeAbort();
      emitAgentEvent({
        runId,
        stream: "lifecycle",
        ...(eventSaved ? {} : { sessionId: "replaced-session" }),
        data: {
          phase: "error",
          error: "Provider sign-in failed",
          errorNotice: notice,
          fallbackExhaustedFailure: true,
        },
      });
      if (eventSaved) {
        await vi.waitFor(() => expect(notices(fixture)).toHaveLength(1), { timeout: 10_000 });
      }
      return markAgentRunFailureReplyPayload({ text: notice });
    });
    const errors = () =>
      vi
        .mocked(fixture.context.broadcast)
        .mock.calls.filter(
          ([event, payload]) =>
            event === "chat" && (payload as { state?: string }).state === "error",
        )
        .map(([, payload]) => (payload as { errorMessage?: string }).errorMessage);
    try {
      await fixture.send();
      await withinTest(
        vi.waitFor(() => expect(fixture.context.dedupe.get(`chat:${runId}`)).toBeDefined(), {
          timeout: 10_000,
        }),
        signal,
      );
      await fixture.finishDispatch();
      const changed = hook === "rewrite" && !policy;
      expect(notices(fixture)).toEqual([
        expect.objectContaining({
          display: true,
          content: changed ? rewritten : notice,
          details: expect.objectContaining({
            runId,
            error: eventSaved ? "Provider sign-in failed" : rewritten,
          }),
        }),
      ]);
      if (policy) {
        expect(errors()).not.toContain(rewritten);
        return;
      }
      if (eventSaved) {
        expect(errors()).toEqual([changed ? rewritten : "Provider sign-in failed"]);
      }
      expect(loadSessionEntry(fixture.scope)).toMatchObject({
        status: "failed",
        lastRunError: changed ? rewritten : "Provider sign-in failed",
      });
      expect(fixture.context.logGateway.warn).not.toHaveBeenCalled();
    } finally {
      await fixture.cleanup();
      heartbeatNotifications.onEvent = () => {};
      subscriptions.transcriptUnsub();
      subscriptions.lifecycleUnsub();
      await subscriptions.agentUnsub();
      await subscriptionParams.scheduler.stop();
    }
  },
);
