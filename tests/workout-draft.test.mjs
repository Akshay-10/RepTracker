import test from "node:test";
import assert from "node:assert/strict";
import { createWorkoutDraft, WorkoutDraftStore, workoutStorageKey, parseWorkoutDraft, replaceDraftExercise, restSeconds } from "../lib/workout-draft.ts";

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

test("failed completion keeps the draft; reopening a completed workout starts unchecked", async () => {
  let fail = true;
  const { store, storage } = setup(undefined, { finish: async () => { if (fail) throw new Error("unavailable"); } });
  await store.initialize(); edit(store, 35, true);
  await assert.rejects(store.finish());
  assert.equal(store.getSnapshot().draft.finishedAt, null);
  store.update((draft) => ({ ...draft, units: { bench: "lb" } }));
  fail = false; await store.finish();
  assert.ok(store.getSnapshot().draft.finishedAt);
  const refreshed = setup(storage); await refreshed.store.initialize();
  assert.equal(refreshed.store.getSnapshot().draft.finishedAt, null);
  assert.equal(refreshed.store.getSnapshot().draft.sets.bench[0].completed, false);
  assert.equal(refreshed.store.getSnapshot().draft.revision, 0);
  assert.equal(refreshed.store.getSnapshot().draft.units.bench, "lb");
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

test("kg/lbs is remembered for each exercise without changing the normalized load", async () => {
  const first = setup(); await first.store.initialize(); edit(first.store, 22.68, true);
  first.store.update((draft) => ({ ...draft, units: { bench: "lb" } }));
  const next = setup(first.storage); await next.store.initialize();
  assert.equal(next.store.getSnapshot().draft.units.bench, "lb");
  assert.equal(next.store.getSnapshot().draft.sets.bench[0].weight, 22.68);
  await first.store.sync(); await next.store.sync();
});

test("fresh-session reset archives the previous draft before clearing sets and rest", async () => {
  let archived;
  const { store } = setup(undefined, { abandon: async (draft) => { archived = structuredClone(draft); } });
  await store.initialize(); edit(store, 65, true);
  store.update((draft) => ({ ...draft, warmupDone: true, rest: { endsAt: Date.now() + 60000, remaining: 60, total: 60 } }));
  await store.restart();
  assert.equal(archived.sets.bench[0].weight, 65);
  assert.equal(archived.sets.bench[0].completed, true);
  assert.equal(store.getSnapshot().draft.sets.bench[0].completed, false);
  assert.equal(store.getSnapshot().draft.rest.total, 0);
  assert.equal(store.getSnapshot().draft.warmupDone, false);
});

test("a failed reset preserves the active session and its local backup", async () => {
  const { store, storage } = setup(undefined, { abandon: async () => { throw new Error("offline"); } });
  await store.initialize(); edit(store, 70, true);
  await assert.rejects(store.restart());
  assert.equal(store.getSnapshot().draft.sets.bench[0].completed, true);
  assert.equal(JSON.parse(storage.getItem(key)).sets.bench[0].weight, 70);
});

test("a completed remote session cannot be resurrected by a dirty local draft", async () => {
  const first = setup(); await first.store.initialize(); edit(first.store, 80, true);
  const finished = { ...first.store.getSnapshot().draft, finishedAt: Date.now() };
  const next = setup(first.storage, { recover: async () => finished });
  await next.store.initialize();
  assert.equal(next.store.getSnapshot().draft.finishedAt, null);
  assert.equal(next.store.getSnapshot().draft.sets.bench[0].completed, false);
  await first.store.sync();
});

test("editing the future plan does not remove exercises from an unfinished session", async () => {
  const first = setup(); await first.store.initialize(); edit(first.store, 57.5, true);
  const changedPlan = { ...workout, exercises: [{ id: "row", sets: 2, lastWeight: 0, repMin: 10 }] };
  const initial = createWorkoutDraft("athlete", changedPlan, sessionId);
  const recovered = parseWorkoutDraft(first.storage.getItem(key), initial);
  assert.equal(recovered.workout.exercises[0].id, "bench");
  assert.equal(recovered.sets.bench[0].weight, 57.5);
  assert.equal(recovered.sets.bench[0].completed, true);
  first.store.setInitial(() => createWorkoutDraft("athlete", changedPlan, "cccccccc-cccc-4ccc-cccc-cccccccccccc"));
  await first.store.restart();
  assert.equal(first.store.getSnapshot().draft.workout.exercises[0].id, "row");
  assert.equal(first.store.getSnapshot().draft.sets.row[0].completed, false);
  await first.store.sync();
});

test("a reset draft uses the latest exercise swaps and a new start time when reopened", async () => {
  const first = setup(); await first.store.initialize(); edit(first.store, 40, true);
  await first.store.finish(); first.store.startAnother();
  const changedPlan = { ...workout, exercises: [{ id: "row", sets: 2, lastWeight: 30, repMin: 10 }] };
  const fresh = new WorkoutDraftStore({ key, storage: () => first.storage,
    cloud: { recover: async () => null, save: async () => {}, finish: async () => {} },
    initial: () => createWorkoutDraft("athlete", changedPlan, "cccccccc-cccc-4ccc-8ccc-cccccccccccc", 9000) });
  await fresh.initialize();
  const result = fresh.getSnapshot();
  assert.equal(result.restored, false);
  assert.equal(result.draft.startedAt, 9000);
  assert.equal(result.draft.sets.row[0].weight, 30);
  assert.equal(result.draft.sets.row[0].completed, false);
  assert.equal(result.draft.sets.bench, undefined);
});

test("an in-session swap preserves other logged sets and restores the replacement with its own load", async () => {
  const { store, storage, calls } = setup();
  const shoulder = { id: "shoulder", sets: 2, lastWeight: 25, repMin: 8 };
  const replacement = { id: "dumbbell", originalExerciseId: "bench", sets: 3, lastWeight: 12.5, repMin: 8 };
  const plan = { ...workout, exercises: [...workout.exercises, shoulder] };
  const initial = createWorkoutDraft("athlete", plan, sessionId, 1000, "lb");
  store.setInitial(() => initial);
  await store.initialize();
  edit(store, 40);
  store.update((draft) => ({ ...draft, sets: { ...draft.sets, shoulder: draft.sets.shoulder.map((set) => ({ ...set, completed: true })) } }));
  store.update((draft) => replaceDraftExercise(draft, "bench", replacement));

  const restored = parseWorkoutDraft(storage.getItem(key), initial);
  assert.deepEqual(restored.workout.exercises.map((exercise) => exercise.id), ["dumbbell", "shoulder"]);
  assert.equal(restored.units.dumbbell, "lb");
  assert.deepEqual(restored.replacedExerciseIds, ["bench"]);
  assert.equal(restored.sets.bench, undefined);
  assert.ok(restored.sets.dumbbell.every((set) => set.weight === 12.5 && !set.completed));
  assert.ok(restored.sets.shoulder.every((set) => set.weight === 25 && set.completed));
  assert.equal(replaceDraftExercise(restored, "shoulder", { ...shoulder, id: "row" }), restored);
  assert.equal(replaceDraftExercise(restored, "dumbbell", shoulder), restored);
  const original = replaceDraftExercise(restored, "dumbbell", workout.exercises[0]);
  assert.deepEqual(original.replacedExerciseIds, ["dumbbell"]);
  await store.sync();
  assert.deepEqual(calls.at(-1).replacedExerciseIds, ["bench"]);
});
