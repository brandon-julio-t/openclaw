// Local proof for openclaw#205881; not part of the PR.
import { appendFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createQuotaResetFixture } from "./quota-reset.test-support.js";

type Entry = Record<string, unknown> & { runId?: string; status?: string };
const out = (value: unknown) =>
  appendFileSync(process.env.OVERLOAD_PROOF_OUT ?? "/dev/null", `${JSON.stringify(value)}\n`);

describe("cron overload-after-tool proof", () => {
  it(
    "records the cause of an overload after a tool call",
    { timeout: 600_000 },
    async (context) => {
      const fixture = await createQuotaResetFixture(context, {
        source: "codex_rate_limits",
        runtime: "openclaw",
      });
      const { client, provider } = fixture;
      const call = <T>(method: string, params: unknown) =>
        client.request<T>(method, params, { timeoutMs: 120_000 });
      const jobState = async (id: string) => {
        const list = await call<{
          jobs: Array<{ id: string; enabled?: boolean; state?: Record<string, unknown> }>;
        }>("cron.list", { includeDisabled: true });
        const job = list.jobs.find((j) => j.id === id);
        return {
          enabled: job?.enabled,
          lastErrorReason: job?.state?.lastErrorReason,
          consecutiveErrors: job?.state?.consecutiveErrors,
          nextRunInMs:
            typeof job?.state?.nextRunAtMs === "number"
              ? job.state.nextRunAtMs - Date.now()
              : undefined,
        };
      };
      const runs = async (id: string) =>
        (await call<{ entries?: Entry[] }>("cron.runs", { id, limit: 10 })).entries ?? [];

      // A scheduled one-shot: the job's own schedule, not a forced run, so cron's retry policy applies.
      provider.armToolThenOverload();
      const job = await call<{ id: string }>("cron.add", {
        name: "Overload proof",
        agentId: "main",
        enabled: true,
        deleteAfterRun: false,
        schedule: { kind: "at", at: new Date(Date.now() + 3_000).toISOString() },
        sessionTarget: "isolated",
        wakeMode: "now",
        payload: { kind: "agentTurn", message: "Run one tool, then return QUOTA_TURN_OK." },
        delivery: { mode: "none" },
      });
      const failed = await vi
        .waitFor(
          async () => {
            const found = (await runs(job.id)).find((e) => e.status === "error");
            expect(found).toBeDefined();
            return found!;
          },
          { interval: 250, timeout: 240_000 },
        )
        .catch(async (error: unknown) => {
          out({
            label: "no-error-run",
            runs: (await runs(job.id)).map((e) => ({
              status: e.status,
              error: e.error,
              errorReason: e.errorReason,
            })),
            provider: provider.proofOverloadState,
            requests: provider.requests.map((r) => {
              let body: Record<string, unknown> = {};
              try {
                body = JSON.parse(r.body ?? "{}");
              } catch {}
              const input = Array.isArray(body.input)
                ? (body.input as Array<Record<string, unknown>>)
                : [];
              return {
                path: r.path,
                model: body.model,
                tail: input
                  .slice(-3)
                  .map((i) => ({
                    type: i.type,
                    role: i.role,
                    name: i.name,
                    out: typeof i.output === "string" ? i.output.slice(0, 300) : undefined,
                  })),
              };
            }),
            responses: provider.responses.map((r) => ({
              status: r.status,
              path: r.path,
              value: JSON.stringify(r.value).slice(0, 400),
            })),
            upgrades: provider.upgrades,
            job: await jobState(job.id),
            errors: provider.errors,
          });
          throw error;
        });
      out({
        label: "scheduled-one-shot-overload-after-tool",
        error: failed.error,
        errorReason: failed.errorReason,
        provider: provider.proofOverloadState,
        job: await jobState(job.id),
      });
      if (process.env.OVERLOAD_PROOF_RETRY === "1") {
        const settled = await vi
          .waitFor(
            async () => {
              const entries = await runs(job.id);
              expect(entries.length).toBeGreaterThanOrEqual(2);
              return entries;
            },
            { interval: 500, timeout: 240_000 },
          )
          .catch(() => undefined);
        out({
          label: "after-retry-window",
          runs: (settled ?? (await runs(job.id))).map((e) => ({
            status: e.status,
            errorReason: e.errorReason,
            runAt: e.runAtMs,
          })),
          job: await jobState(job.id),
        });
      }
    },
  );
});
