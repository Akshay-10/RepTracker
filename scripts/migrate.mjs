import { readFile } from "node:fs/promises";
import pg from "pg";

const connectionString = process.env.SUPABASE_DB_URL;
if (!connectionString) throw new Error("Add SUPABASE_DB_URL to .env before running migrations.");
const connection = new pg.Client({ connectionString, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 10000 });
try {
  await connection.connect();
  const { rows: [{ bootstrapped, workoutFlows }] } = await connection.query(`select
    to_regprocedure('public.create_default_workout_plan()') is not null as bootstrapped,
    to_regprocedure('public.save_workout_session(jsonb)') is not null as "workoutFlows"`);
  const apply = async (file) => connection.query(await readFile(new URL(`../supabase/${file}`, import.meta.url), "utf8"));
  if (!bootstrapped) await apply("bootstrap.sql");
  if (!workoutFlows) await apply("migrations/20261019_workout_flows.sql");
  await apply("migrations/20261201_tracking.sql");
  console.log("Tracking plan, workout storage, and weight logging are ready.");
} catch (error) {
  console.error("Migration failed:", error.code ?? "unknown", error.message.replace(/postgres(?:ql)?:\/\/\S+/g, "[connection]"));
  process.exitCode = 1;
} finally { await connection.end(); }
