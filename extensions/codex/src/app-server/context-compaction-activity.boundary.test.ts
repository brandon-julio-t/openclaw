// Real-store proof that a native Codex compaction bounds OpenClaw's mirrored model context.
import { embeddedAgentLog } from "openclaw/plugin-sdk/agent-harness-runtime";
import { SessionManager } from "openclaw/plugin-sdk/agent-sessions";
import {
  clearRuntimeConfigSnapshot,
  setRuntimeConfigSnapshot,
} from "openclaw/plugin-sdk/runtime-config-snapshot";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { persistCodexContextCompactionActivity } from "./context-compaction-activity.js";
import { setupSessionHistoryFixtures } from "./session-history.test-support.js";

const { writeSqliteSession } = setupSessionHistoryFixtures();

beforeEach(() => setRuntimeConfigSnapshot({}));
afterEach(() => clearRuntimeConfigSnapshot());

function messageText(message: { content?: unknown }): string {
  const { content } = message;
  if (typeof content === "string") {
    return content;
  }
  return Array.isArray(content)
    ? content.map((part: { text?: string }) => part.text ?? "").join("")
    : "";
}

describe("persistCodexContextCompactionActivity mirror boundary", () => {
  it("stops the mirrored model context at the native compaction", async () => {
    const warn = vi.spyOn(embeddedAgentLog, "warn");
    const session = await writeSqliteSession();
    await session.append({ role: "user", content: "before compaction", timestamp: 3 });
    await session.append({ role: "assistant", content: "earlier answer", timestamp: 4 });

    const activity = {
      sessionTarget: session.sessionTarget,
      provider: "openai",
      model: "gpt-5.6-luna",
      tokensAfter: 1200,
      threadId: "thread-1",
      turnId: "turn-1",
      itemId: "compact-1",
      timestamp: 5,
    };
    await persistCodexContextCompactionActivity(activity);
    // Codex can redeliver the completed item; the transcript keeps one boundary.
    await persistCodexContextCompactionActivity(activity);

    expect(warn.mock.calls).toEqual([]);
    await session.append({ role: "user", content: "after compaction", timestamp: 6 });
    await session.append({ role: "assistant", content: "later answer", timestamp: 7 });

    // The embedded runner and its compaction read the unlimited model context.
    const context = (
      await SessionManager.openModelContextAsync(session.sessionTarget)
    ).buildSessionContext();
    const texts = context.messages.map(messageText);

    expect(texts).not.toContain("sqlite prompt");
    expect(texts).not.toContain("before compaction");
    expect(texts.slice(-2)).toEqual(["after compaction", "later answer"]);
    expect(context.messages.filter((message) => message.role === "compactionSummary")).toHaveLength(
      1,
    );
  });
});
