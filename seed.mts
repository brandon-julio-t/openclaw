const root = process.cwd();
const imp = (p: string) => import(`${root}/src/${p}`);
const { ensureProfileForEmail } = await imp("state/user-profiles.ts");
const { replaceSessionEntrySync } = await imp("config/sessions/session-accessor.ts");
const { setCanonicalUserPreferences } = await imp("state/user-preferences.ts");
const { setRuntimeConfigSnapshot } = await imp("config/runtime-snapshot.ts");
setRuntimeConfigSnapshot({ agents: { entries: { main: {} } } });
const profile = ensureProfileForEmail("alice@example.com");
const key = (n: number) => `agent:main:dashboard:00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const now = Date.now();
["Weekly plan", "Launch checklist", "Team notes"].forEach((label, i) =>
  replaceSessionEntrySync({ agentId: "main", sessionKey: key(i) }, { sessionId: key(i).slice(-36), label, updatedAt: now - i * 60000, createdAt: now - i * 60000, visibility: "shared", createdActor: { type: "human", source: "profile", id: profile.id } }));
const list = [`session:${key(0)}`, ...Array.from({ length: 59 }, (_, i) => `session:${key(100 + i)}`)];
const r = await setCanonicalUserPreferences(profile.id, { "ui.railShortcuts": list });
console.log("seeded", r?.ok, list.length, "pins", Buffer.byteLength(JSON.stringify(list)), "bytes");
process.exit(0);
