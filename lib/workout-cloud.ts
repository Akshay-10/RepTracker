import { createClient } from "@/utils/supabase/client";
import { createWorkoutDraft, parseWorkoutDraft, type WorkoutCloud, type WorkoutDraft } from "@/lib/workout-draft";
import type { WorkoutDay } from "@/lib/types";

export function createWorkoutCloud(userId: string, workout: WorkoutDay): WorkoutCloud {
  const client = () => createClient();
  return {
    async recover(local) {
      if (local?.finishedAt) return local;
      const supabase = client();
      let query = supabase.from("workout_sessions")
        .select("id,started_at,completed_at,status,notes,workout_sets(exercise_id,set_number,weight,reps,completed)")
        .eq("user_id", userId);
      query = local
        ? query.eq("id", local.sessionId)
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
        finishedAt: data.status === "completed" ? Date.parse(data.completed_at) || Date.now() : null };
    },
    async save(draft) {
      const supabase = client();
      // A client-generated ID makes retries and rapid taps target the same session.
      const { error: sessionError } = await supabase.from("workout_sessions").upsert({
        id: draft.sessionId, user_id: userId, workout_day_id: workout.databaseId,
        started_at: new Date(draft.startedAt).toISOString(), status: "active",
      }, { onConflict: "id", ignoreDuplicates: true }).abortSignal(AbortSignal.timeout(10000));
      if (sessionError) throw sessionError;
      const { data: session, error: readError } = await supabase.from("workout_sessions")
        .select("status").eq("id", draft.sessionId).eq("user_id", userId).abortSignal(AbortSignal.timeout(10000)).single();
      if (readError) throw readError;
      if (session.status !== "active") throw new Error("This workout has already ended. Refresh to view it.");
      const rows = Object.values(draft.sets).flat().map((set) => ({
        session_id: draft.sessionId, exercise_id: set.exerciseId, set_number: set.setNumber,
        weight: set.weight, reps: set.reps, completed: set.completed,
        rest_seconds: workout.exercises.find((exercise) => exercise.id === set.exerciseId)?.rest ?? 90,
      }));
      const { error: setsError } = await supabase.from("workout_sets").upsert(rows,
        { onConflict: "session_id,exercise_id,set_number" }).abortSignal(AbortSignal.timeout(10000));
      if (setsError) throw setsError;
      const { data, error } = await supabase.from("workout_sessions")
        .update({ notes: JSON.stringify({ ...draft, syncedRevision: draft.revision }) })
        .eq("id", draft.sessionId).eq("user_id", userId).eq("status", "active")
        .select("id").abortSignal(AbortSignal.timeout(10000)).single();
      if (error || !data) throw error ?? new Error("Session could not be updated.");
    },
    async finish(draft: WorkoutDraft) {
      const supabase = client();
      const { data, error } = await supabase.from("workout_sessions").select("status")
        .eq("id", draft.sessionId).eq("user_id", userId).abortSignal(AbortSignal.timeout(10000)).single();
      if (error) throw error;
      // Handles a lost completion response without completing the workout twice.
      if (data.status === "completed") return;
      const { error: finishError } = await supabase.rpc("finish_workout_session", { p_session_id: draft.sessionId })
        .abortSignal(AbortSignal.timeout(15000));
      if (finishError) throw new Error("Could not finish the workout. Your sets are saved; please retry.");
    },
  };
}
