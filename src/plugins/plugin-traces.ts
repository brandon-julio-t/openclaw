import {
  areDiagnosticsEnabledForProcess,
  emitDiagnosticEventWithTrustedTraceContext,
} from "../infra/diagnostic-events.js";

/** Bounded, content-free attributes; string values are reduced to low-cardinality tokens. */
type PluginSpanAttributes = Readonly<Record<string, string | number | boolean>>;

/** Records plugin work as child spans of the current OpenClaw run through the host's exporter. */
export type PluginTracesApi = {
  /**
   * Runs `fn` and, when diagnostics are enabled, records it as a span named `name` under the
   * active run. The host binds the plugin id and parent; outside a run nothing is exported.
   * Throws on an invalid name; the callback's result or error passes through unchanged.
   */
  withSpan: <T>(
    name: string,
    fn: () => T | Promise<T>,
    options?: { attributes?: PluginSpanAttributes },
  ) => Promise<T>;
};

const SPAN_NAME_RE = /^[a-z][a-z0-9_.-]{0,63}$/u;
const ATTRIBUTE_KEY_RE = /^[a-z][a-z0-9_]{0,31}$/u;
const ATTRIBUTE_VALUE_RE = /^[A-Za-z0-9_.:-]{1,64}$/u;
const MAX_ATTRIBUTES = 8;

function boundedAttributes(attributes: PluginSpanAttributes | undefined) {
  const bounded: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(attributes ?? {}).slice(0, MAX_ATTRIBUTES)) {
    if (!ATTRIBUTE_KEY_RE.test(key)) {
      continue;
    }
    if (typeof value === "string") {
      bounded[key] = ATTRIBUTE_VALUE_RE.test(value) ? value : "other";
    } else if (typeof value === "boolean" || Number.isFinite(value)) {
      bounded[key] = value;
    }
  }
  return bounded;
}

/** Host-bound span helper for one plugin; the id comes from the registry, never the caller. */
export function createPluginTracesApi(pluginId: string): PluginTracesApi {
  return {
    async withSpan(name, fn, options) {
      if (!SPAN_NAME_RE.test(name)) {
        throw new Error(
          `plugin ${pluginId}: span name must match ${SPAN_NAME_RE.source}, got ${JSON.stringify(name)}`,
        );
      }
      if (!areDiagnosticsEnabledForProcess()) {
        return await fn();
      }
      const startedAt = performance.now();
      let outcome: "completed" | "failed" = "completed";
      try {
        return await fn();
      } catch (error) {
        outcome = "failed";
        throw error;
      } finally {
        const attributes = boundedAttributes(options?.attributes);
        // Payload stays untrusted, but the ambient trace context is the OpenClaw run scope
        // the plugin was invoked in, so exporters can nest this span under that run.
        emitDiagnosticEventWithTrustedTraceContext({
          type: "plugin.span.completed",
          pluginId,
          spanName: name,
          durationMs: Math.max(0, performance.now() - startedAt),
          outcome,
          ...(Object.keys(attributes).length > 0 ? { attributes } : {}),
        });
      }
    },
  };
}
