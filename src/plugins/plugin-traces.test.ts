import { afterEach, describe, expect, it } from "vitest";
import {
  onDiagnosticEvent,
  resetDiagnosticEventsForTest,
  setDiagnosticsEnabledForProcess,
  waitForDiagnosticEventsDrained,
  type DiagnosticEventPayload,
} from "../infra/diagnostic-events.js";
import { createPluginTracesApi } from "./plugin-traces.js";

async function recordedPluginSpans(run: () => Promise<unknown>) {
  const seen: DiagnosticEventPayload[] = [];
  const stop = onDiagnosticEvent((event) => {
    if (event.type === "plugin.span.completed") {
      seen.push(event);
    }
  });
  try {
    await run().catch(() => undefined);
    await waitForDiagnosticEventsDrained();
  } finally {
    stop();
  }
  return seen;
}

describe("createPluginTracesApi", () => {
  afterEach(() => {
    resetDiagnosticEventsForTest();
  });

  it("records the callback under the host-bound plugin id with bounded attributes", async () => {
    setDiagnosticsEnabledForProcess(true);
    const traces = createPluginTracesApi("demo-plugin");

    const spans = await recordedPluginSpans(async () => {
      expect(
        await traces.withSpan("profile.read", async () => "ok", {
          attributes: {
            store: "sqlite",
            rows: 3,
            cached: false,
            note: "free text!",
            "Bad Key": "x",
          },
        }),
      ).toBe("ok");
    });

    expect(spans).toHaveLength(1);
    expect(spans[0]).toMatchObject({
      type: "plugin.span.completed",
      pluginId: "demo-plugin",
      spanName: "profile.read",
      outcome: "completed",
      attributes: { store: "sqlite", rows: 3, cached: false, note: "other" },
    });
    expect(spans[0]).not.toHaveProperty(["attributes", "Bad Key"]);
  });

  it("passes a callback error through and records the span as failed", async () => {
    setDiagnosticsEnabledForProcess(true);
    const traces = createPluginTracesApi("demo-plugin");
    const failure = new Error("send failed");

    const spans = await recordedPluginSpans(async () => {
      await expect(
        traces.withSpan("channel.send", async () => {
          throw failure;
        }),
      ).rejects.toBe(failure);
    });

    expect(spans.map((span) => "outcome" in span && span.outcome)).toEqual(["failed"]);
  });

  it("runs the callback without recording while diagnostics are disabled", async () => {
    setDiagnosticsEnabledForProcess(false);
    const traces = createPluginTracesApi("demo-plugin");

    const spans = await recordedPluginSpans(async () => {
      expect(await traces.withSpan("profile.read", () => 7)).toBe(7);
    });

    expect(spans).toEqual([]);
  });

  it("rejects span names that are not low-cardinality identifiers", async () => {
    const traces = createPluginTracesApi("demo-plugin");

    await expect(traces.withSpan("Read profile for +6590000000", () => 1)).rejects.toThrow(
      /span name must match/u,
    );
  });
});
