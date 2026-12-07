import { expect, it, vi } from "vitest";
import type { CodexAppServerBindingStore } from "./session-binding.js";
import { purgeOwnerlessCodexThreads } from "./thread-purge.js";

const DAY_MS = 86_400_000;
const now = 100 * DAY_MS;

type Thread = {
  id: string;
  updatedAt: number;
  parentThreadId?: string;
  status?: { type: string };
};

function codexHome(threads: Thread[], owned: string[] = []) {
  const live = new Map(threads.map((thread) => [thread.id, thread]));
  const bindingStore = {
    hasOtherThreadOwner: vi.fn(async (threadId: string) => owned.includes(threadId)),
    withThreadArchiveFence: vi.fn(async <T>(run: () => Promise<T>) => await run()),
  } as unknown as CodexAppServerBindingStore;
  const requests = {
    listThreads: vi.fn(async (request: Record<string, unknown>) => {
      if (request.archived === true) {
        return { data: [], nextCursor: null };
      }
      const ancestor = request.ancestorThreadId;
      const data = [...live.values()]
        .filter((thread) =>
          typeof ancestor === "string" ? thread.parentThreadId === ancestor : true,
        )
        .toSorted((a, b) => a.updatedAt - b.updatedAt);
      return { data, nextCursor: null };
    }),
    readThread: vi.fn(async (threadId: string) => ({ thread: live.get(threadId) })),
    // Codex deletes the spawned subtree with its root.
    deleteThread: vi.fn(async (threadId: string) => {
      for (const thread of live.values()) {
        if (thread.id === threadId || thread.parentThreadId === threadId) {
          live.delete(thread.id);
        }
      }
    }),
  };
  return { bindingStore, requests, live };
}

const daysAgo = (days: number) => (now - days * DAY_MS) / 1000;

it("deletes only idle root threads past the cutoff that no OpenClaw session owns", async () => {
  const home = codexHome(
    [
      { id: "old-unowned", updatedAt: daysAgo(30), status: { type: "notLoaded" } },
      { id: "old-owned", updatedAt: daysAgo(30) },
      { id: "old-active", updatedAt: daysAgo(30), status: { type: "active" } },
      { id: "old-child", updatedAt: daysAgo(30), parentThreadId: "old-unowned" },
      { id: "recent", updatedAt: daysAgo(1) },
    ],
    ["old-owned"],
  );

  const result = await purgeOwnerlessCodexThreads({
    bindingStore: home.bindingStore,
    requests: home.requests,
    cutoffMs: now - 7 * DAY_MS,
    dryRun: false,
  });

  expect(result.deleted).toEqual(["old-unowned"]);
  expect(home.requests.deleteThread).toHaveBeenCalledExactlyOnceWith("old-unowned");
  expect(result.skipped.map(({ threadId }) => threadId).toSorted()).toEqual([
    "old-active",
    "old-owned",
  ]);
  expect([...home.live.keys()]).toEqual(["old-owned", "old-active", "recent"]);
});

it("keeps a root whose spawned descendant an OpenClaw session still owns", async () => {
  const home = codexHome(
    [
      { id: "root", updatedAt: daysAgo(30) },
      { id: "child", updatedAt: daysAgo(30), parentThreadId: "root" },
    ],
    ["child"],
  );

  const result = await purgeOwnerlessCodexThreads({
    bindingStore: home.bindingStore,
    requests: home.requests,
    cutoffMs: now - 7 * DAY_MS,
    dryRun: false,
  });

  expect(result.deleted).toEqual([]);
  expect(result.skipped).toEqual([{ threadId: "root", reason: expect.stringContaining("owned") }]);
  expect(home.requests.deleteThread).not.toHaveBeenCalled();
});

it("lists what a dry run would delete without deleting it", async () => {
  const home = codexHome([{ id: "old", updatedAt: daysAgo(30) }]);

  const result = await purgeOwnerlessCodexThreads({
    bindingStore: home.bindingStore,
    requests: home.requests,
    cutoffMs: now - 7 * DAY_MS,
    dryRun: true,
  });

  expect(result.eligible).toEqual([{ threadId: "old", updatedAtMs: now - 30 * DAY_MS }]);
  expect(result.deleted).toEqual([]);
  expect(home.requests.deleteThread).not.toHaveBeenCalled();
});
