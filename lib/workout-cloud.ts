import { createClient } from "@/utils/supabase/client";
import { createWorkoutDraft, parseWorkoutDraft, type WorkoutCloud, type WorkoutDraft } from "@/lib/workout-draft";
import type { WorkoutDay } from "@/lib/types";

function saveError(error: { code?: string; message?: string }) {
  if (error.code === "PGRST202") return new Error("Workout storage needs an update before it can sync. Your sets are saved on this device.");
  if (error.code === "42501" || error.code === "PGRST301") return new Error("Your sign-in expired. Sign in again to sync your saved sets.");
  return new Error(error.message || "Unable to reach workout storage. Your sets are saved on this device; retry when connected.");
}

export function createWorkoutCloud(userId: string, workout: WorkoutDay, activeSessionId?: string | null): WorkoutCloud {
  const client = () => createClient();
  return {
    async recover(local) {
      if (local?.finishedAt || (!local?.revision && activeSessionId === null)) return null;
      const supabase = client();
      let query = supabase.from("workout_sessions")
        .select("id,started_at,completed_at,status,notes,workout_sets(exercise_id,set_number,weight,reps,completed)")
        .eq("user_id", userId);
      const sessionId = (local?.revision ? local.sessionId : null) ?? activeSessionId;
      query = sessionId
        ? query.eq("id", sessionId)
        : query.eq("workout_day_id", workout.databaseId!).eq("status", "active").order("started_at", { ascending: false }).limit(1);
      const { data, error } = await query.abortSignal(AbortSignal.timeout(6000)).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const initial = createWorkoutDraft(userId, workout, data.id, Date.parse(data.started_at));
      const metadata = parseWorkoutDraft(data.notes, initial);
      const draft = metadata ?? initial;
      for (const row of data.workout_sets ?? []) {
        const sets = draft.sets[row.exercise_id];
        const index = sets?.findIndex((set) => set.setNumber === row.set_number) ?? -1;
        if (index >= 0) sets[index] = { exerciseId: row.exercise_id, setNumber: row.set_number,
          weight: Number(row.weight), reps: row.reps, completed: row.completed };
      }
      return { ...draft, revision: Math.max(1, draft.revision), syncedRevision: Math.max(1, draft.revision),
        finishedAt: data.status === "completed" || data.status === "abandoned" ? Date.parse(data.completed_at) || Date.now() : null };
    },
    async save(draft) {
      // Session, sets, units, and draft metadata commit in one transaction.
      const { error } = await client().rpc("save_workout_session", {
        p_draft: { ...draft, syncedRevision: draft.revision },
      }).abortSignal(AbortSignal.timeout(15000));
      if (error) throw saveError(error);
    },
    async finish(draft: WorkoutDraft) {
      const { error: finishError } = await client().rpc("finish_workout_session", { p_session_id: draft.sessionId })
        .abortSignal(AbortSignal.timeout(15000));
      if (finishError) throw saveError(finishError);
    },
    async abandon(draft) {
      const { error } = await client().from("workout_sessions").update({ status: "abandoned" })
        .eq("id", draft.sessionId).eq("user_id", userId).eq("status", "active")
        .abortSignal(AbortSignal.timeout(10000));
      if (error) throw saveError(error);
    },
  };
}
