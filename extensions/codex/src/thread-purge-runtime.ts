import { listAgentIds, resolveAgentDir } from "openclaw/plugin-sdk/agent-scope-runtime";
import type { OpenClawConfig } from "openclaw/plugin-sdk/config-contracts";
import { ErrorCodes, errorShape } from "openclaw/plugin-sdk/gateway-runtime";
import type { GatewayRequestHandlerOptions } from "openclaw/plugin-sdk/gateway-runtime";
import { resolvePluginConfigObject } from "openclaw/plugin-sdk/plugin-config-runtime";
import { z } from "zod";
import { CODEX_CONTROL_METHODS } from "./app-server/capabilities.js";
import { readCodexPluginConfig, resolveCodexAppServerRuntimeOptions } from "./app-server/config.js";
import type { CodexAppServerBindingStore } from "./app-server/session-binding.js";
import { purgeOwnerlessCodexThreads } from "./app-server/thread-purge.js";
import { codexControlRequest } from "./command-rpc.js";

const paramsSchema = z
  .object({
    agentId: z.string().min(1),
    olderThanMs: z.number().int().positive(),
    dryRun: z.boolean().optional(),
  })
  .strict();

/** Deletes idle agent-home Codex threads that no OpenClaw session owns any more. */
export async function handleCodexThreadPurge(
  { params, respond, context }: GatewayRequestHandlerOptions,
  bindingStore: CodexAppServerBindingStore,
): Promise<void> {
  const parsed = paramsSchema.safeParse(params);
  if (!parsed.success) {
    respond(
      false,
      undefined,
      errorShape(ErrorCodes.INVALID_REQUEST, "Expected agentId and a positive olderThanMs."),
    );
    return;
  }
  const { agentId, olderThanMs, dryRun = false } = parsed.data;
  const config: OpenClawConfig = context.getRuntimeConfig();
  if (!listAgentIds(config).includes(agentId)) {
    respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "Unknown agent."));
    return;
  }
  const pluginConfig = readCodexPluginConfig(resolvePluginConfigObject(config, "codex"));
  // A user-home connection shares its threads with the person's own Codex clients.
  if (resolveCodexAppServerRuntimeOptions({ pluginConfig }).start.homeScope === "user") {
    respond(
      false,
      undefined,
      errorShape(ErrorCodes.INVALID_REQUEST, "Purge only runs on agent-scoped Codex homes."),
    );
    return;
  }
  const options = {
    config,
    agentId,
    agentDir: resolveAgentDir(config, agentId),
    authProfileId: null,
  };
  try {
    const result = await purgeOwnerlessCodexThreads({
      bindingStore,
      cutoffMs: Date.now() - olderThanMs,
      dryRun,
      requests: {
        listThreads: (request) =>
          codexControlRequest(pluginConfig, CODEX_CONTROL_METHODS.listThreads, request, options),
        readThread: (threadId) =>
          codexControlRequest(
            pluginConfig,
            CODEX_CONTROL_METHODS.readThread,
            { threadId, includeTurns: false },
            options,
          ),
        deleteThread: async (threadId) => {
          await codexControlRequest(
            pluginConfig,
            CODEX_CONTROL_METHODS.deleteThread,
            { threadId },
            options,
          );
        },
      },
    });
    respond(true, result);
  } catch (error) {
    respond(
      false,
      undefined,
      errorShape(ErrorCodes.UNAVAILABLE, error instanceof Error ? error.message : String(error)),
    );
  }
}
