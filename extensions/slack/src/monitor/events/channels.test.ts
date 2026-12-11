import type { AllMiddlewareArgs } from "@slack/bolt";
import {
  clearRuntimeConfigSnapshot,
  setRuntimeConfigSnapshot,
} from "openclaw/plugin-sdk/runtime-config-snapshot";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { createSlackRuntimeContextReader } from "../runtime-policy.js";
import { registerSlackChannelEvents, registerSlackChannelIdChangedEvent } from "./channels.js";
import { createSlackSystemEventTestHarness } from "./system-event-test-harness.js";

const {
  enqueueSystemEventMock,
  getSlackListenerWriteClientMock,
  mutateConfigFileMock,
  readConfigSnapshotMock,
} = vi.hoisted(() => ({
  enqueueSystemEventMock: vi.fn(),
  getSlackListenerWriteClientMock: vi.fn(),
  mutateConfigFileMock: vi.fn(),
  readConfigSnapshotMock: vi.fn(),
}));

vi.mock("openclaw/plugin-sdk/system-event-runtime", () => ({
  enqueueRoutedSystemEvent: (
    text: unknown,
    route: { sessionKey: unknown },
    options: Record<string, unknown>,
  ) => enqueueSystemEventMock(text, { ...options, sessionKey: route.sessionKey }),
}));
vi.mock("../../client.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../client.js")>()),
  getSlackListenerWriteClient: (...args: unknown[]) => getSlackListenerWriteClientMock(...args),
}));
vi.mock("openclaw/plugin-sdk/channel-config-writes", () => ({
  resolveChannelConfigWrites: () => true,
}));
vi.mock("openclaw/plugin-sdk/config-mutation", () => ({
  mutateConfigFile: (...args: unknown[]) => mutateConfigFileMock(...args),
  readConfigFileSnapshotForWrite: (...args: unknown[]) => readConfigSnapshotMock(...args),
}));
type SlackChannelHandler = (args: {
  event: Record<string, unknown>;
  body: unknown;
  context?: Record<string, unknown>;
  client?: AllMiddlewareArgs["client"];
}) => Promise<void>;

function createChannelContext(params?: {
  trackEvent?: () => void;
  shouldDropMismatchedSlackEvent?: (body: unknown) => boolean;
}) {
  const harness = createSlackSystemEventTestHarness();
  if (params?.shouldDropMismatchedSlackEvent) {
    harness.ctx.shouldDropMismatchedSlackEvent = params.shouldDropMismatchedSlackEvent;
  }
  registerSlackChannelEvents({ ctx: harness.ctx, trackEvent: params?.trackEvent });
  registerSlackChannelIdChangedEvent({ ctx: harness.ctx, trackEvent: params?.trackEvent });
  return {
    ctx: harness.ctx,
    getHandler: (name: string) => harness.getHandler(name) as SlackChannelHandler | null,
    getCreatedHandler: () => harness.getHandler("channel_created") as SlackChannelHandler | null,
  };
}

function requireChannelHandler(handler: SlackChannelHandler | null): SlackChannelHandler {
  if (!handler) {
    throw new Error("expected Slack channel_created handler");
  }
  return handler;
}

describe("registerSlackChannelEvents", () => {
  afterEach(() => clearRuntimeConfigSnapshot());
  beforeEach(() => {
    enqueueSystemEventMock.mockClear();
    mutateConfigFileMock.mockReset();
    readConfigSnapshotMock.mockReset();
  });

  it("does not track mismatched events", async () => {
    const trackEvent = vi.fn();
    const { getCreatedHandler } = createChannelContext({
      trackEvent,
      shouldDropMismatchedSlackEvent: () => true,
    });
    const createdHandler = requireChannelHandler(getCreatedHandler());

    await createdHandler({
      event: {
        channel: { id: "C1", name: "general" },
      },
      body: { api_app_id: "A_OTHER" },
    });

    expect(trackEvent).not.toHaveBeenCalled();
    expect(enqueueSystemEventMock).not.toHaveBeenCalled();
  });

  it("tracks accepted events", async () => {
    const trackEvent = vi.fn();
    const { getCreatedHandler } = createChannelContext({ trackEvent });
    const createdHandler = requireChannelHandler(getCreatedHandler());

    await createdHandler({
      event: {
        channel: { id: "C1", name: "general" },
      },
      body: { event_id: "Ev-channel-1" },
    });

    expect(trackEvent).toHaveBeenCalledTimes(1);
    expect(enqueueSystemEventMock).toHaveBeenCalledWith("Slack channel created: #general.", {
      sessionKey: "agent:main:main",
      contextKey: "slack:channel:created:C1:Ev-channel-1",
    });
  });

  describe("autoJoinPublicChannels", () => {
    function createJoinContext(slackConfig: Record<string, unknown>) {
      const channelContext = createChannelContext();
      const join = vi.fn(async () => ({ ok: true }));
      channelContext.ctx.cfg = {
        channels: { slack: slackConfig },
      } as typeof channelContext.ctx.cfg;
      (channelContext.ctx.app as { client?: unknown }).client = { conversations: { join } };
      return { ...channelContext, join };
    }

    it("joins a newly created public channel when enabled", async () => {
      const { getCreatedHandler, join } = createJoinContext({ autoJoinPublicChannels: true });

      await requireChannelHandler(getCreatedHandler())({
        event: { channel: { id: "C9", name: "new-room" } },
        body: { event_id: "Ev-join-1" },
      });

      expect(join).toHaveBeenCalledWith({ channel: "C9" });
      expect(enqueueSystemEventMock).toHaveBeenCalledTimes(1);
    });

    it("does not join by default", async () => {
      const { getCreatedHandler, join } = createJoinContext({});

      await requireChannelHandler(getCreatedHandler())({
        event: { channel: { id: "C9", name: "new-room" } },
        body: { event_id: "Ev-join-2" },
      });

      expect(join).not.toHaveBeenCalled();
    });

    it("does not join renamed channels or channels denied by policy", async () => {
      const { ctx, getHandler, join } = createJoinContext({ autoJoinPublicChannels: true });

      await requireChannelHandler(getHandler("channel_rename"))({
        event: { channel: { id: "C9", name: "old", name_normalized: "renamed" } },
        body: { event_id: "Ev-join-3" },
      });
      ctx.isChannelAllowed = () => false;
      await requireChannelHandler(getHandler("channel_created"))({
        event: { channel: { id: "C10", name: "blocked" } },
        body: { event_id: "Ev-join-4" },
      });

      expect(join).not.toHaveBeenCalled();
    });

    it("lets an account setting override the channel-wide one", async () => {
      const { getCreatedHandler, join } = createJoinContext({
        autoJoinPublicChannels: true,
        accounts: { default: { autoJoinPublicChannels: false } },
      });

      await requireChannelHandler(getCreatedHandler())({
        event: { channel: { id: "C9", name: "new-room" } },
        body: { event_id: "Ev-join-6" },
      });

      expect(join).not.toHaveBeenCalled();
    });

    it("joins enterprise channels through the event workspace's write client", async () => {
      const { ctx, getCreatedHandler, join } = createJoinContext({ autoJoinPublicChannels: true });
      ctx.installationIdentity = { kind: "enterprise", apiAppId: "A_GRID", enterpriseId: "E_GRID" };
      const listener = { token: "listener-T111" } as AllMiddlewareArgs["client"];
      const scopedJoin = vi.fn(async () => ({ ok: true }));
      getSlackListenerWriteClientMock.mockReturnValueOnce({
        conversations: { join: scopedJoin },
      });

      await requireChannelHandler(getCreatedHandler())({
        event: { channel: { id: "C9", name: "new-room" } },
        body: { api_app_id: "A_GRID", event_id: "Ev-join-7" },
        context: { isEnterpriseInstall: true, enterpriseId: "E_GRID", teamId: "T111" },
        client: listener,
      });

      expect(getSlackListenerWriteClientMock).toHaveBeenCalledWith(
        expect.objectContaining({ listenerClient: listener, teamId: "T111" }),
      );
      expect(scopedJoin).toHaveBeenCalledWith({ channel: "C9" });
      expect(join).not.toHaveBeenCalled();
    });

    it("skips an enterprise join without a workspace write client", async () => {
      const { ctx, getCreatedHandler, join } = createJoinContext({ autoJoinPublicChannels: true });
      ctx.installationIdentity = { kind: "enterprise", apiAppId: "A_GRID", enterpriseId: "E_GRID" };
      getSlackListenerWriteClientMock.mockReturnValueOnce(undefined);

      await requireChannelHandler(getCreatedHandler())({
        event: { channel: { id: "C9", name: "new-room" } },
        body: { api_app_id: "A_GRID", event_id: "Ev-join-8" },
        context: { isEnterpriseInstall: true, enterpriseId: "E_GRID", teamId: "T111" },
        client: { token: "listener-T111" } as AllMiddlewareArgs["client"],
      });

      expect(join).not.toHaveBeenCalled();
      expect(enqueueSystemEventMock).toHaveBeenCalledTimes(1);
    });

    it("still reports the new channel when the join fails", async () => {
      const { ctx, getCreatedHandler, join } = createJoinContext({ autoJoinPublicChannels: true });
      const log = vi.fn();
      ctx.runtime.log = log;
      join.mockRejectedValueOnce(new Error("missing_scope"));

      await requireChannelHandler(getCreatedHandler())({
        event: { channel: { id: "C9", name: "new-room" } },
        body: { event_id: "Ev-join-5" },
      });

      expect(log).toHaveBeenCalledWith(expect.stringContaining("missing_scope"));
      expect(enqueueSystemEventMock).toHaveBeenCalledTimes(1);
    });
  });

  it("keeps enterprise channel notifications isolated by listener workspace", async () => {
    const { ctx, getHandler } = createChannelContext();
    ctx.installationIdentity = {
      kind: "enterprise",
      apiAppId: "A_GRID",
      enterpriseId: "E_GRID",
    };
    const resolveSessionKey = vi.fn(
      async (input: Parameters<typeof ctx.resolveSlackSystemEventRoute>[0]) => ({
        agentId: "main",
        sessionKey: `session:${input.eventScope?.teamId ?? "workspace"}`,
      }),
    );
    ctx.resolveSlackSystemEventRoute = resolveSessionKey;

    const cases = [
      {
        name: "channel_created",
        event: { channel: { id: "C1", name: "general" } },
        message: "Slack channel created: #general.",
        kind: "created",
      },
      {
        name: "channel_rename",
        event: { channel: { id: "C1", name: "old-name", name_normalized: "new-name" } },
        message: "Slack channel renamed: #new-name.",
        kind: "renamed",
      },
    ] as const;

    for (const teamId of ["T111", "T222"]) {
      for (const eventCase of cases) {
        const handler = requireChannelHandler(getHandler(eventCase.name));
        await handler({
          event: eventCase.event,
          body: { api_app_id: "A_GRID", event_id: `Ev-${eventCase.name}-${teamId}` },
          context: {
            isEnterpriseInstall: true,
            enterpriseId: "E_GRID",
            teamId,
          },
          client: { token: `listener-${teamId}` } as AllMiddlewareArgs["client"],
        });
      }
    }

    expect(enqueueSystemEventMock).toHaveBeenCalledTimes(4);
    for (const [index, teamId] of ["T111", "T222"].entries()) {
      for (const [caseIndex, eventCase] of cases.entries()) {
        expect(enqueueSystemEventMock).toHaveBeenNthCalledWith(
          index * cases.length + caseIndex + 1,
          eventCase.message,
          {
            sessionKey: `session:${teamId}`,
            contextKey: `slack:channel:${teamId}:${eventCase.kind}:C1:Ev-${eventCase.name}-${teamId}`,
          },
        );
      }
    }
  });

  it.each(["channel_created", "channel_rename"])(
    "rejects enterprise %s events without validated listener scope",
    async (eventName) => {
      const trackEvent = vi.fn();
      const { ctx, getHandler } = createChannelContext({ trackEvent });
      ctx.installationIdentity = {
        kind: "enterprise",
        apiAppId: "A_GRID",
        enterpriseId: "E_GRID",
      };
      const handler = requireChannelHandler(getHandler(eventName));

      await handler({
        event: { channel: { id: "C1", name: "general" } },
        body: { api_app_id: "A_GRID", event_id: `Ev-${eventName}` },
        context: {
          isEnterpriseInstall: true,
          enterpriseId: "E_GRID",
        },
        client: { token: "listener" } as AllMiddlewareArgs["client"],
      });

      expect(trackEvent).not.toHaveBeenCalled();
      expect(enqueueSystemEventMock).not.toHaveBeenCalled();
    },
  );

  it("publishes channel-ID migration without rewriting an admitted policy, including after retry", async () => {
    const oldChannelId = "COLD12345";
    const newChannelId = "CNEW12345";
    const initialConfig = {
      channels: { slack: { channels: { [oldChannelId]: { enabled: true } } } },
    };
    let persistedConfig = structuredClone(initialConfig);
    const persistenceError = new Error("disk full");
    readConfigSnapshotMock.mockImplementation(async () => ({
      snapshot: {
        hash: "base-hash",
        sourceConfig: structuredClone(persistedConfig),
      },
    }));
    mutateConfigFileMock
      .mockRejectedValueOnce(persistenceError)
      .mockImplementationOnce(
        async (params: { mutate: (draft: typeof initialConfig) => unknown }) => {
          const draft = structuredClone(persistedConfig);
          const result = params.mutate(draft);
          persistedConfig = draft;
          setRuntimeConfigSnapshot(draft, draft);
          return { result, nextConfig: draft };
        },
      );
    const { ctx, getHandler } = createChannelContext();
    ctx.cfg = structuredClone(initialConfig) as never;
    ctx.accountId = "default";
    ctx.runtime.error = vi.fn();
    setRuntimeConfigSnapshot(ctx.cfg, ctx.cfg);
    ctx.readRuntimeContext = createSlackRuntimeContextReader(ctx, "synthetic-lookup");
    const admitted = await ctx.readRuntimeContext();
    const handler = requireChannelHandler(getHandler("channel_id_changed"));
    const turnAdoptionLifecycle = {
      admission: "exclusive",
      abortSignal: new AbortController().signal,
      onAdopted: vi.fn(),
      onDeferred: vi.fn(),
      onAbandoned: vi.fn(),
    };
    const args = {
      event: {
        type: "channel_id_changed",
        old_channel_id: oldChannelId,
        new_channel_id: newChannelId,
      },
      body: {},
      context: { openclawIngressLifecycle: turnAdoptionLifecycle },
    };

    await expect(handler(args)).rejects.toBe(persistenceError);
    expect(ctx.cfg.channels?.slack?.channels).toHaveProperty(oldChannelId);
    expect(ctx.cfg.channels?.slack?.channels).not.toHaveProperty(newChannelId);
    expect(persistedConfig.channels.slack.channels).toHaveProperty(oldChannelId);

    await expect(handler(args)).resolves.toBeUndefined();
    expect(admitted.cfg.channels?.slack?.channels).toHaveProperty(oldChannelId);
    expect(admitted.cfg.channels?.slack?.channels).not.toHaveProperty(newChannelId);
    const current = await ctx.readRuntimeContext();
    expect(current.channelsConfig).not.toHaveProperty(oldChannelId);
    expect(current.channelsConfig).toHaveProperty(newChannelId);
    expect(persistedConfig.channels.slack.channels).not.toHaveProperty(oldChannelId);
    expect(persistedConfig.channels.slack.channels).toHaveProperty(newChannelId);
    expect(mutateConfigFileMock).toHaveBeenCalledTimes(2);
  });
});
