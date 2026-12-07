import { formatErrorMessage } from "openclaw/plugin-sdk/agent-harness-runtime";
import { normalizeBoundedOptionalString as readBoundedId } from "openclaw/plugin-sdk/string-coerce-runtime";
import { isJsonObject, type CodexThreadListParams } from "./protocol.js";
import type { CodexAppServerBindingStore } from "./session-binding.js";
import { assertCodexArchiveDescendantsUnowned } from "./thread-archive-guard.js";
import { withCodexAppServerThreadMutation } from "./thread-ownership.js";

const PAGE_LIMIT = 100;
const MAX_PAGES = 1_000;
const MAX_THREAD_ID_LENGTH = 256;

export type CodexThreadPurgeRequests = {
  listThreads(request: CodexThreadListParams): Promise<unknown>;
  readThread(threadId: string): Promise<unknown>;
  deleteThread(threadId: string): Promise<void>;
};

export type CodexThreadPurgeResult = {
  dryRun: boolean;
  cutoffMs: number;
  /** Root threads that passed every check; deleted unless this was a dry run. */
  eligible: { threadId: string; updatedAtMs: number; path?: string }[];
  deleted: string[];
  skipped: { threadId: string; reason: string }[];
};

const secondsToMs = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value * 1000 : undefined;

function readStatus(response: unknown): string | undefined {
  const thread =
    isJsonObject(response) && isJsonObject(response.thread) ? response.thread : response;
  if (!isJsonObject(thread) || !isJsonObject(thread.status)) {
    return undefined;
  }
  return typeof thread.status.type === "string" ? thread.status.type : undefined;
}

/**
 * Explicit reclamation for the agent's own Codex home. Ordinary session deletion keeps native
 * history so a later session can attach it; this deletes only root threads that no OpenClaw
 * session owns, that are idle, untouched since the cutoff, and whose spawned descendants are
 * unowned and idle too, because Codex deletes the whole subtree.
 */
export async function purgeOwnerlessCodexThreads(params: {
  bindingStore: CodexAppServerBindingStore;
  requests: CodexThreadPurgeRequests;
  cutoffMs: number;
  dryRun: boolean;
}): Promise<CodexThreadPurgeResult> {
  const result: CodexThreadPurgeResult = {
    dryRun: params.dryRun,
    cutoffMs: params.cutoffMs,
    eligible: [],
    deleted: [],
    skipped: [],
  };
  const skip = (threadId: string, reason: string) => result.skipped.push({ threadId, reason });
  const assertIdle = async (threadId: string) => {
    const status = readStatus(await params.requests.readThread(threadId));
    if (status === "active") {
      throw new Error("Codex thread is active");
    }
  };

  const candidates: CodexThreadPurgeResult["eligible"] = [];
  let pages = 0;
  for (const archived of [false, true]) {
    let cursor: string | undefined;
    do {
      if (pages++ >= MAX_PAGES) {
        throw new Error("Codex thread enumeration exceeded its safety limit");
      }
      const response = await params.requests.listThreads({
        archived,
        limit: PAGE_LIMIT,
        sortKey: "updated_at",
        sortDirection: "asc",
        useStateDbOnly: true,
        ...(cursor ? { cursor } : {}),
      });
      if (!isJsonObject(response) || !Array.isArray(response.data)) {
        throw new Error("Codex app-server returned an invalid thread-list response");
      }
      let reachedCutoff = false;
      for (const thread of response.data) {
        if (!isJsonObject(thread)) {
          continue;
        }
        const threadId = readBoundedId(thread.id, MAX_THREAD_ID_LENGTH);
        const updatedAtMs = secondsToMs(thread.updatedAt);
        if (!threadId || updatedAtMs === undefined) {
          continue;
        }
        if (updatedAtMs >= params.cutoffMs) {
          reachedCutoff = true;
          break;
        }
        // A descendant goes with its root; deleting it alone would orphan the root's record.
        if (thread.parentThreadId || thread.ephemeral === true) {
          continue;
        }
        candidates.push({
          threadId,
          updatedAtMs,
          ...(typeof thread.path === "string" ? { path: thread.path } : {}),
        });
      }
      const next = response.nextCursor;
      cursor = !reachedCutoff && typeof next === "string" && next ? next : undefined;
    } while (cursor);
  }

  for (const candidate of candidates) {
    const { threadId } = candidate;
    try {
      await params.bindingStore.withThreadArchiveFence(() =>
        withCodexAppServerThreadMutation(threadId, async () => {
          if (await params.bindingStore.hasOtherThreadOwner(threadId)) {
            throw new Error("owned by an OpenClaw session");
          }
          await assertIdle(threadId);
          await assertCodexArchiveDescendantsUnowned({
            bindingStore: params.bindingStore,
            threadId,
            listPage: (request) => params.requests.listThreads(request),
            assertDescendantIdle: assertIdle,
          });
          result.eligible.push(candidate);
          if (!params.dryRun) {
            await params.requests.deleteThread(threadId);
            result.deleted.push(threadId);
          }
        }),
      );
    } catch (error) {
      skip(threadId, formatErrorMessage(error));
    }
  }
  return result;
}
