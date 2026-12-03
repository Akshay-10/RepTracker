// Integration checks run inside a rolled-back transaction against the configured DB.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
const client = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 10000 });
const passes = [];
try {
  await client.connect();
  await client.query("begin");
  const swapsMigration = await readFile(new URL("../supabase/migrations/20261203_workout_swaps.sql", import.meta.url), "utf8");
  await client.query(swapsMigration.replace(/^begin;\s*/i, "").replace(/commit;\s*$/i, ""));
  const userId = randomUUID();
  await client.query("insert into auth.users(id,email,raw_user_meta_data,raw_app_meta_data,aud,role,created_at,updated_at) values($1,$2,'{\"name\":\"Workout flow QA\"}','{}','authenticated','authenticated',now(),now())", [userId, `flowqa.${userId}@example.com`]);
  await client.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: userId, role: "authenticated" })]);
  await client.query("set local role authenticated");
  await client.query("select public.create_default_workout_plan()");
  const days = (await client.query("select d.id,d.title,count(*) filter(where e.muscle_group<>'Core')::int as main,count(*) filter(where e.muscle_group='Core')::int as abs from workout_days d join workout_day_exercises w on w.workout_day_id=d.id join exercises e on e.id=w.exercise_id where d.user_id=$1 group by d.id order by d.day_of_week", [userId])).rows;
  assert.equal(days.length, 6);
  for (const day of days) { assert.ok(day.main >= 1 && day.main <= 5); assert.equal(day.abs, 1); }
  assert.ok(!days.some((day) => /^abs$|^core$/i.test(day.title)));
  passes.push("default plans: max five main exercises plus one abs each training day");
  const workoutId = days[0].id;
  const exercises = (await client.query("select w.exercise_id as id,w.sets,w.reps_min,w.reps_max,w.rest_seconds,e.muscle_group from workout_day_exercises w join exercises e on e.id=w.exercise_id where w.workout_day_id=$1 order by w.sort_order", [workoutId])).rows;
  const draft = { version: 2, userId, workoutId, sessionId: randomUUID(), startedAt: Date.now() - 86400000, updatedAt: Date.now(), revision: 1, syncedRevision: 1,
    units: { [exercises[0].id]: "lb", [exercises[1].id]: "kg" }, sets: Object.fromEntries(exercises.map((e) => [e.id, [{ exerciseId: e.id, setNumber: 1, weight: e.muscle_group === "Core" ? 0 : 22.68, reps: 10, completed: true }]])), variants: {}, warmupDone: false, rest: { endsAt: null, remaining: 0, total: 0 }, finishedAt: null };
  await client.query("select public.save_workout_session($1)", [draft]);
  await client.query("select public.save_workout_session($1)", [draft]);
  assert.equal((await client.query("select count(*)::int as count from workout_sessions where id=$1", [draft.sessionId])).rows[0].count, 1);
  assert.equal((await client.query("select count(*)::int as count from workout_sets where session_id=$1", [draft.sessionId])).rows[0].count, exercises.length);
  const metadata = JSON.parse((await client.query("select notes from workout_sessions where id=$1", [draft.sessionId])).rows[0].notes);
  assert.deepEqual(metadata.units, draft.units);
  passes.push("atomic saves: retry creates no duplicate sessions or sets; independent units persist");
  async function rejects(sql, params) {
    await client.query("savepoint expected_failure");
    let failed = false;
    try { await client.query(sql, params); } catch { failed = true; }
    await client.query("rollback to savepoint expected_failure");
    assert.equal(failed, true, "expected database rejection");
  }
  await rejects("select public.save_workout_session($1)", [{ ...draft, revision: 0 }]);
  await rejects("select public.save_workout_session($1)", [{ ...draft, userId: randomUUID() }]);
  await rejects("select public.save_workout_session($1)", [{ ...draft, revision: 2, sets: { ...draft.sets, [exercises[0].id]: [{ ...draft.sets[exercises[0].id][0], reps: -1 }] } }]);
  assert.equal(JSON.parse((await client.query("select notes from workout_sessions where id=$1", [draft.sessionId])).rows[0].notes).revision, 1);
  passes.push("invalid, stale, and cross-account writes are rejected without partial saves");

  const outgoing = exercises[0].id;
  const replacement = (await client.query("select id from exercises where slug='barbell-bench-press'")).rows[0].id;
  const pendingSets = { ...draft.sets, [outgoing]: [{ ...draft.sets[outgoing][0], completed: false }] };
  const pendingDraft = { ...draft, sets: pendingSets, sessionId: randomUUID(), syncedRevision: 0 };
  const swappedSets = { ...pendingSets, [replacement]: [{ ...pendingSets[outgoing][0], exerciseId: replacement, weight: 30 }] };
  delete swappedSets[outgoing];
  const swappedDraft = { ...pendingDraft, sets: swappedSets, replacedExerciseIds: [outgoing], revision: 2, syncedRevision: 1 };
  await client.query("select public.save_workout_session($1)", [pendingDraft]);
  await client.query("select public.save_workout_session($1)", [swappedDraft]);
  await client.query("select public.save_workout_session($1)", [swappedDraft]);
  const swappedRows = (await client.query("select exercise_id,completed from workout_sets where session_id=$1", [pendingDraft.sessionId])).rows;
  assert.equal(swappedRows.length, exercises.length);
  assert.ok(!swappedRows.some((set) => set.exercise_id === outgoing));
  assert.deepEqual(swappedRows.find((set) => set.exercise_id === replacement), { exercise_id: replacement, completed: false });
  assert.ok(swappedRows.find((set) => set.exercise_id === exercises[1].id).completed);

  const concurrentId = randomUUID();
  await client.query("select public.save_workout_session($1)", [{ ...pendingDraft, sessionId: concurrentId }]);
  await client.query("select public.save_workout_session($1)", [{ ...draft, sessionId: concurrentId, revision: 2 }]);
  await rejects("select public.save_workout_session($1)", [{ ...swappedDraft, sessionId: concurrentId }]);
  assert.equal((await client.query("select completed from workout_sets where session_id=$1 and exercise_id=$2", [concurrentId, outgoing])).rows[0].completed, true);
  passes.push("in-session swaps replace pending sets atomically, preserving other sets and concurrent completions");

  await client.query("select public.finish_workout_session($1)", [draft.sessionId]);
  const completed = (await client.query("select status,completed_at,duration_minutes from workout_sessions where id=$1", [draft.sessionId])).rows[0];
  assert.equal(completed.status, "completed"); assert.equal(completed.duration_minutes, 360);
  const recordsBefore = (await client.query("select count(*)::int as n from personal_records where user_id=$1", [userId])).rows[0].n;
  await client.query("select public.finish_workout_session($1)", [draft.sessionId]);
  assert.equal((await client.query("select count(*)::int as n from personal_records where user_id=$1", [userId])).rows[0].n, recordsBefore);
  assert.equal((await client.query("select completed_at from workout_sessions where id=$1", [draft.sessionId])).rows[0].completed_at.getTime(), completed.completed_at.getTime());
  await rejects("select public.save_workout_session($1)", [{ ...draft, revision: 2 }]);
  passes.push("old-session completion and double-finish retries are safe; completed sessions cannot reactivate");
  const plan = { title: "Edited QA workout", dayOfWeek: 1, duration: 55, exercises: exercises.map((e) => ({ exerciseId: e.id, sets: 2, repMin: 9, repMax: 12, rest: 60 })) };
  await client.query("select public.update_workout_plan_day($1,$2)", [workoutId, plan]);
  assert.equal((await client.query("select title from workout_days where id=$1", [workoutId])).rows[0].title, plan.title);
  assert.equal((await client.query("select count(*)::int as n from workout_sets where session_id=$1", [draft.sessionId])).rows[0].n, exercises.length);
  await rejects("select public.update_workout_plan_day($1,$2)", [workoutId, { ...plan, exercises: plan.exercises.slice(0, 2) }]);
  await rejects("select public.update_workout_plan_day($1,$2)", [workoutId, { ...plan, dayOfWeek: 2 }]);
  assert.equal((await client.query("select title from workout_days where id=$1", [workoutId])).rows[0].title, plan.title);
  passes.push("plan edits persist, enforce exercise/day limits, and preserve completed history");
  console.log(passes.map((message) => `PASS ${message}`).join("\n"));
} catch (error) { console.error("Flow verification failed:", error.code ?? "", error.message); process.exitCode = 1; }
finally { await client.query("rollback").catch(() => {}); await client.end(); }
