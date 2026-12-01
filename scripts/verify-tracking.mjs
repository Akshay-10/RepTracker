import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

const db = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 10_000 });
const user = randomUUID();
const previousUser = randomUUID();
const query = (sql, params) => db.query(sql, params);
const applyInTransaction = async (file) => {
  const migration = await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8");
  await query(migration.replace(/^begin;\s*/i, "").replace(/commit;\s*$/i, ""));
};
const setAccountClaims = (id) => query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: id, role: "authenticated" })]);

try {
  await db.connect();
  await query("begin");
  await applyInTransaction("20261201_tracking.sql");
  for (const id of [user, previousUser]) {
    await query("insert into auth.users (id,email,raw_user_meta_data,raw_app_meta_data,aud,role,created_at,updated_at) values ($1,$2,'{}','{}','authenticated','authenticated',now(),now())", [id, `tracking.qa.${id}@example.com`]);
  }
  await setAccountClaims(previousUser);
  await query("set local role authenticated");
  await query("select public.ensure_tracking_plan()");
  const previousRows = (await query(`select d.id, d.day_of_week, w.id as exercise_row
    from workout_days d join workout_day_exercises w on w.workout_day_id=d.id
    where d.user_id=$1 and w.sort_order=1 order by d.day_of_week`, [previousUser])).rows;

  await setAccountClaims(user);
  await query("select public.create_default_workout_plan()");
  const original = (await query("select id from workout_days where user_id=$1 and day_of_week=1", [user])).rows[0].id;
  const oldExercise = (await query("select exercise_id from workout_day_exercises where workout_day_id=$1 order by sort_order limit 1", [original])).rows[0].exercise_id;
  const historic = randomUUID();
  await query("insert into workout_sessions(id,user_id,workout_day_id,status) values ($1,$2,$3,'completed')", [historic, user, original]);
  await query("insert into workout_sets(session_id,exercise_id,set_number,weight,reps,completed) values ($1,$2,1,30,10,true)", [historic, oldExercise]);

  await query("reset role");
  await applyInTransaction("20261201213000_biceps_frequency.sql");
  const updatedRows = (await query(`select d.id, d.day_of_week, w.id as exercise_row
    from workout_days d left join workout_day_exercises w on w.workout_day_id=d.id and w.sort_order=1
    where d.user_id=$1 order by d.day_of_week`, [previousUser])).rows;
  assert.equal(updatedRows[0].id, previousRows[0].id);
  assert.equal(updatedRows[0].exercise_row, null);
  assert.notEqual(updatedRows[1].exercise_row, previousRows[1].exercise_row);
  assert.deepEqual(updatedRows.map((day) => day.id), previousRows.map((day) => day.id));
  await query("set local role authenticated");
  assert.equal((await query("select has_function_privilege('public.apply_tracking_plan(uuid,boolean)','EXECUTE') as allowed")).rows[0].allowed, false);
  assert.equal((await query("select public.ensure_tracking_plan() as upgraded")).rows[0].upgraded, false);
  const days = (await query(`select d.id, d.title, d.day_of_week, array_agg(e.muscle_group order by w.sort_order) as muscles,
    coalesce(sum(w.sets) filter (where e.muscle_group='Biceps'),0)::int as biceps_sets,
    array_agg(e.slug order by w.sort_order) as slugs from workout_days d join workout_day_exercises w on w.workout_day_id=d.id
    join exercises e on e.id=w.exercise_id where d.user_id=$1 group by d.id order by d.sort_order`, [user])).rows;
  assert.deepEqual(days.map((day) => day.title), ["Push Strength", "Pull Strength", "Quad Focus", "Push + Biceps", "Glutes & Hamstrings", "Pull Volume"]);
  assert.equal(days[0].id, original);
  assert.equal((await query("select workout_day_id from workout_sessions where id=$1", [historic])).rows[0].workout_day_id, original);
  assert.equal((await query("select count(*)::int n from workout_sets where session_id=$1", [historic])).rows[0].n, 1);
  assert.ok(days.every((day) => day.muscles.filter((muscle) => muscle === "Core").length === 1));
  assert.equal(new Set(days.map((day) => day.slugs.at(-1))).size, 6);
  for (const muscle of ["Chest", "Back", "Legs"]) assert.equal(days.filter((day) => day.muscles.includes(muscle)).length, 2);
  assert.deepEqual(days.filter((day) => day.muscles.includes("Chest")).map((day) => day.day_of_week), [1, 4]);
  assert.deepEqual(days.filter((day) => day.muscles.includes("Biceps")).map((day) => day.day_of_week), [2, 4, 6]);
  assert.deepEqual(days.filter((day) => day.biceps_sets).map((day) => day.biceps_sets), [5, 2, 4]);
  assert.deepEqual(days.map((day) => day.slugs[0]), ["barbell-bench-press", "neutral-lat-pulldown", "hack-squat", "incline-machine-press", "romanian-deadlift", "wide-lat-pulldown"]);
  assert.ok(days.find((day) => day.day_of_week === 4).slugs.includes("cable-curl"));
  await query("update workout_days set title='Custom push' where id=$1", [original]);
  assert.equal((await query("select public.ensure_tracking_plan() as upgraded")).rows[0].upgraded, false);
  assert.equal((await query("select public.ensure_tracking_plan(true) as upgraded")).rows[0].upgraded, true);
  console.log("PASS three biceps days, two chest days, Sunday rest, six core movements, persisted plan upgrades, and preserved workout history");

  await query("reset role");
  await query("update workout_days set updated_at=now() + interval '1 second' where user_id=$1 and day_of_week=2", [previousUser]);
  await applyInTransaction("20261201214000_saturday_legs.sql");
  const editedTuesday = (await query("select title from workout_days where user_id=$1 and day_of_week=2", [previousUser])).rows[0];
  assert.equal(editedTuesday.title, "Pull Strength");
  await query("set local role authenticated");
  assert.equal((await query("select public.ensure_tracking_plan() as upgraded")).rows[0].upgraded, false);
  const readTrainingDays = async () => (await query(`select d.id, d.title, d.day_of_week, d.estimated_duration,
    array_agg(w.id order by w.sort_order) as exercise_rows, array_agg(e.muscle_group order by w.sort_order) as muscles,
    array_agg(e.slug order by w.sort_order) as slugs from workout_days d join workout_day_exercises w on w.workout_day_id=d.id
    join exercises e on e.id=w.exercise_id where d.user_id=$1 and d.active group by d.id order by d.sort_order`, [user])).rows;
  const saturdayPlan = await readTrainingDays();
  assert.deepEqual(saturdayPlan.map((day) => day.id), days.map((day) => day.id));
  assert.deepEqual(saturdayPlan.map((day) => day.title), ["Push Strength + Biceps", "Core Recovery", "Pull Strength", "Push Volume", "Pull Volume", "Legs"]);
  assert.deepEqual(saturdayPlan.filter((day) => day.muscles.includes("Legs")).map((day) => day.day_of_week), [6]);
  assert.deepEqual(saturdayPlan.filter((day) => day.muscles.includes("Biceps")).map((day) => day.day_of_week), [1, 3, 5]);
  assert.deepEqual(saturdayPlan.filter((day) => day.muscles.includes("Chest")).map((day) => day.day_of_week), [1, 4]);
  assert.deepEqual(saturdayPlan.filter((day) => day.muscles.includes("Back")).map((day) => day.day_of_week), [3, 5]);
  assert.ok(saturdayPlan.every((day) => day.day_of_week !== 0 && day.muscles.filter((muscle) => muscle === "Core").length === 1));
  assert.deepEqual(saturdayPlan[1].slugs, ["dead-bug"]);
  assert.deepEqual(saturdayPlan.at(-1).slugs, ["hack-squat", "romanian-deadlift", "bulgarian-split-squat", "seated-leg-curl", "standing-calf-raise", "reverse-crunch"]);
  assert.equal((await query("select count(*)::int n from workout_sets where session_id=$1", [historic])).rows[0].n, 1);
  console.log("PASS Saturday-only leg training, three biceps days, Sunday rest, and preserved workout history");

  await query("reset role");
  await applyInTransaction("20261201215000_light_tuesday.sql");
  await query("set local role authenticated");
  assert.equal((await query("select has_function_privilege('public.add_light_tuesday(uuid)','EXECUTE') as allowed")).rows[0].allowed, false);
  assert.equal((await query("select public.ensure_tracking_plan() as upgraded")).rows[0].upgraded, false);
  const lightTuesdayPlan = await readTrainingDays();
  assert.deepEqual(lightTuesdayPlan.filter((day) => day.day_of_week !== 2), saturdayPlan.filter((day) => day.day_of_week !== 2));
  const tuesday = lightTuesdayPlan[1];
  assert.equal(tuesday.id, saturdayPlan[1].id);
  assert.equal(tuesday.title, "Light Shoulders & Core");
  assert.equal(tuesday.estimated_duration, 20);
  assert.equal(tuesday.exercise_rows.at(-1), saturdayPlan[1].exercise_rows[0]);
  assert.deepEqual(tuesday.slugs, ["wall-slide", "band-external-rotation", "scapular-push-up", "dead-bug"]);
  assert.deepEqual(tuesday.muscles, ["Shoulders", "Shoulders", "Shoulders", "Core"]);
  console.log("PASS light Tuesday update, preserved abs slot, unchanged weekly split, and no duplicate slots on retry");

  const { rows: [today] } = await query(`select (now() at time zone 'Asia/Kolkata')::date::text as date,
    ((now() at time zone 'Asia/Kolkata')::date - 1)::text as yesterday,
    ((now() at time zone 'Asia/Kolkata')::date + 1)::text as tomorrow`);
  const log = async (date, kg) => (await query("select id, measured_on::text, weight_kg from public.log_body_weight($1,$2)", [date, kg])).rows[0];
  const first = await log(today.date, 80.123);
  assert.equal(first.weight_kg, "80.12300");
  await query("update body_metrics set chest_cm=100.5,notes='Existing measurement' where id=$1", [first.id]);
  const sameDay = await log(today.date, 79.95);
  assert.equal(sameDay.id, first.id);
  assert.equal(sameDay.weight_kg, "79.95000");
  await log(today.yesterday, 90.25);
  const weightRows = (await query("select weight_kg,chest_cm,notes from body_metrics where user_id=$1 order by measured_on desc", [user])).rows;
  assert.deepEqual(weightRows, [{ weight_kg: "79.95000", chest_cm: "100.5", notes: "Existing measurement" }, { weight_kg: "90.25000", chest_cm: null, notes: null }]);
  assert.equal((await query("select current_weight_kg from profiles where id=$1", [user])).rows[0].current_weight_kg, "79.95");
  for (const [date, weight] of [[today.tomorrow, 70], [today.date, 0], [today.date, -1], [today.date, 1000], [today.date, "NaN"]]) {
    await query("savepoint invalid_weight");
    await assert.rejects(log(date, weight), { code: "22023" });
    await query("rollback to savepoint invalid_weight");
  }
  console.log("PASS weight insert, decimal precision, same-day edits, backdating, measurement preservation, and invalid inputs");
} catch (error) {
  console.error("Tracking verification failed:", error.message);
  process.exitCode = 1;
} finally {
  await query("rollback").catch(() => {});
  await db.end();
}
