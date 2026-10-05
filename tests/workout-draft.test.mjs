import test from "node:test";
import assert from "node:assert/strict";
import { createWorkoutDraft, WorkoutDraftStore, workoutStorageKey, parseWorkoutDraft, restSeconds } from "../lib/workout-draft.ts";

const workout = { databaseId: "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa", key: "monday", exercises: [
  { id: "bench", sets: 3, lastWeight: 20, repMin: 8 },
] };
const sessionId = "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb";
const key = workoutStorageKey("athlete", workout.databaseId);
function memory() {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
}
function setup(storage = memory(), overrides = {}) {
  const calls = [];
  const cloud = { recover: async () => null, save: async (draft) => { calls.push(structuredClone(draft)); }, finish: async () => {}, ...overrides };
  const store = new WorkoutDraftStore({ key, storage: () => storage, cloud,
    initial: () => createWorkoutDraft("athlete", workout, sessionId, 1000) });
  return { store, storage, calls };
}
const edit = (store, value, completed = false) => store.update((draft) => ({ ...draft,
  sets: { ...draft.sets, bench: draft.sets.bench.map((set, index) => index === 0 ? { ...set, weight: value, completed } : set) },
}));

test("restoration never overwrites the draft with empty defaults, including duplicate initialization", async () => {
  const first = setup(); await first.store.initialize();
  edit(first.store, 42.5, true);
  const saved = first.storage.getItem(key);
  let release;
  const second = setup(first.storage, { recover: () => new Promise((resolve) => { release = resolve; }) });
  const loading = second.store.initialize();
  assert.equal(second.store.initialize(), loading);
  assert.equal(first.storage.getItem(key), saved);
  assert.equal(second.store.getSnapshot().ready, false);
  release(null); await loading;
  assert.equal(second.store.getSnapshot().draft.sets.bench[0].weight, 42.5);
  assert.equal(second.store.getSnapshot().draft.sets.bench[0].completed, true);
  await first.store.sync(); await second.store.sync();
});

test("unsaved inputs, warm-up, variants, start time and rest deadline survive immediate refresh", async () => {
  const first = setup(); await first.store.initialize();
  edit(first.store, 31.25);
  first.store.update((draft) => ({ ...draft, warmupDone: true,
    variants: { bench: { name: "Dumbbell press", equipment: "Dumbbell" } },
    rest: { endsAt: 70000, remaining: 60, total: 60 } }));
  const fresh = setup(first.storage); await fresh.store.initialize();
  const draft = fresh.store.getSnapshot().draft;
  assert.equal(draft.sets.bench[0].weight, 31.25);
  assert.equal(draft.sets.bench[0].completed, false);
  assert.equal(draft.warmupDone, true); assert.equal(draft.startedAt, 1000);
  assert.equal(draft.variants.bench.name, "Dumbbell press");
  assert.equal(restSeconds(draft.rest, 55000), 15);
  assert.equal(restSeconds(draft.rest, 80000), 0);
  await first.store.sync(); await fresh.store.sync();
});

test("failed saves retain the draft and retry the same session", async () => {
  let failing = true;
  const savedIds = [];
  const { store, storage } = setup(undefined, { save: async (draft) => {
    savedIds.push(draft.sessionId); if (failing) throw new Error("offline");
  } });
  await store.initialize(); edit(store, 50, true);
  await assert.rejects(store.sync());
  assert.equal(JSON.parse(storage.getItem(key)).sets.bench[0].weight, 50);
  assert.ok(store.getSnapshot().error);
  failing = false; await store.sync();
  assert.equal(store.getSnapshot().draft.syncedRevision, store.getSnapshot().draft.revision);
  assert.deepEqual(savedIds, [sessionId, sessionId]);
});

test("rapid edits serialize cloud writes and finish waits for the newest values", async () => {
  let release;
  const events = [];
  const { store } = setup(undefined, {
    save: async (draft) => {
      events.push(`save:${draft.sets.bench[0].weight}`);
      if (events.length === 1) await new Promise((resolve) => { release = resolve; });
    }, finish: async (draft) => { events.push(`finish:${draft.sets.bench[0].weight}`); },
  });
  await store.initialize(); edit(store, 40, true); const pending = store.sync();
  edit(store, 42.5, true); edit(store, 45, true);
  assert.equal(store.sync(), pending);
  const finish = store.finish();
  assert.equal(store.getSnapshot().finishing, true);
  release(); await finish;
  assert.deepEqual(events, ["save:40", "save:45", "finish:45"]);
  assert.ok(store.getSnapshot().draft.finishedAt);
});

test("failed completion keeps the draft and completed sessions remain complete after reload", async () => {
  let fail = true;
  const { store, storage } = setup(undefined, { finish: async () => { if (fail) throw new Error("unavailable"); } });
  await store.initialize(); edit(store, 35, true);
  await assert.rejects(store.finish());
  assert.equal(store.getSnapshot().draft.finishedAt, null);
  fail = false; await store.finish();
  const refreshed = setup(storage); await refreshed.store.initialize();
  assert.ok(refreshed.store.getSnapshot().draft.finishedAt);
  assert.equal(refreshed.store.getSnapshot().draft.sets.bench[0].weight, 35);
});

test("cloud recovery works when the local copy is missing, and dirty local edits win", async () => {
  const remote = createWorkoutDraft("athlete", workout, sessionId, 1000);
  remote.revision = remote.syncedRevision = 2;
  remote.sets.bench[0].weight = 55; remote.sets.bench[0].completed = true;
  const restored = setup(undefined, { recover: async () => structuredClone(remote) });
  await restored.store.initialize(); assert.equal(restored.store.getSnapshot().draft.sets.bench[0].weight, 55);
  edit(restored.store, 60, true);
  const next = setup(restored.storage, { recover: async () => structuredClone(remote) });
  await next.store.initialize(); assert.equal(next.store.getSnapshot().draft.sets.bench[0].weight, 60);
  await restored.store.sync(); await next.store.sync();
});

test("bad storage cannot crash logging and account keys cannot mix", async () => {
  const { store } = setup({ getItem: () => { throw new Error("disabled"); }, setItem: () => { throw new Error("quota"); } });
  await store.initialize(); edit(store, 45); await store.sync();
  assert.equal(store.getSnapshot().localError, true);
  assert.equal(store.getSnapshot().draft.sets.bench[0].weight, 45);
  const initial = createWorkoutDraft("athlete", workout, sessionId);
  assert.equal(parseWorkoutDraft("{broken", initial), null);
  assert.equal(parseWorkoutDraft(JSON.stringify({ ...initial, userId: "other" }), initial), null);
  assert.notEqual(workoutStorageKey("athlete", "day"), workoutStorageKey("other", "day"));
});

test("legacy drafts migrate without losing completed sets", async () => {
  const storage = memory();
  const draft = createWorkoutDraft("athlete", workout, sessionId);
  draft.sets.bench[0].weight = 77.5; draft.sets.bench[0].completed = true;
  storage.setItem(`repforge-active-workout-${workout.databaseId}`, JSON.stringify(draft.sets));
  storage.setItem(`repforge-active-workout-${workout.databaseId}-session`, sessionId);
  const { store } = setup(storage); await store.initialize();
  assert.equal(store.getSnapshot().draft.sets.bench[0].weight, 77.5);
  assert.ok(storage.getItem(key)); await store.sync();
});
