import { createClient } from "@/utils/supabase/server";
import { normalizeWeightUnit } from "@/lib/units";
import { perSideExercises, shiftDate, toWeighIn, trackingDate, weekDays, type ExerciseOption, type TrackingDay, type TrackingSession } from "@/lib/tracking";

const legacyNames = ["Chest + Triceps", "Back + Biceps", "Shoulders + Arms", "Chest + Back", "Upper Body Hypertrophy", "Legs"];

export async function getTrackingData(userId: string) {
  const supabase = await createClient();
  const today = trackingDate();
  const loadDays = () => supabase.from("workout_days")
    .select("id,day_of_week,title,muscle_groups,estimated_duration,block_type,created_at,updated_at,workout_day_exercises(exercise_id,slot_id,sort_order,sets,reps_min,reps_max,rest_seconds)")
    .eq("user_id", userId).eq("active", true);

  const [initialPlan, preferences, weight, exercises, activity] = await Promise.all([
    loadDays(),
    supabase.from("user_preferences").select("units,auto_start_rest_timer").eq("user_id", userId).maybeSingle(),
    supabase.from("body_metrics").select("id,measured_on,weight_kg").eq("user_id", userId).order("measured_on", { ascending: false }).limit(120),
    supabase.from("exercises").select("id,slug,name,muscle_group,target_muscle,equipment,movement_pattern,form_tips").order("name"),
    supabase.from("workout_sessions").select("id,workout_day_id,status,started_at,completed_at,workout_sets(exercise_id,weight,set_number)")
      .eq("user_id", userId).eq("workout_sets.completed", true)
      .or(`status.eq.active,and(status.eq.completed,started_at.gte.${shiftDate(today, -60)}T00:00:00+05:30)`)
      .order("started_at", { ascending: false }).limit(30),
  ]);

  let plan = initialPlan;
  let setupError = "";
  const existing = plan.data ?? [];
  const oldDefault = existing.length === 6 && existing.every((day) => day.created_at === day.updated_at &&
    (day.title === legacyNames[day.day_of_week - 1] || (day.day_of_week === 6 && day.title === "Legs + Abs")));
  if (!plan.error && (existing.length === 0 || oldDefault)) {
    const upgrade = await supabase.rpc("ensure_tracking_plan");
    if (upgrade.error) setupError = "The weekly plan update is temporarily unavailable.";
    else plan = await loadDays();
  }

  const lastLoads = new Map<string, number>();
  const sessions: TrackingSession[] = [];
  for (const session of activity.data ?? []) {
    if (session.workout_day_id && (session.status === "completed" || session.status === "active")) {
      sessions.push({ id: session.id, dayId: session.workout_day_id, status: session.status,
        date: trackingDate(new Date(session.completed_at ?? session.started_at)) });
    }
    if (session.status !== "completed") continue;
    for (const set of [...session.workout_sets].sort((a, b) => b.set_number - a.set_number)) {
      if (!lastLoads.has(set.exercise_id)) lastLoads.set(set.exercise_id, Number(set.weight));
    }
  }

  const catalog: ExerciseOption[] = (exercises.data ?? []).map((row) => ({
    id: row.id, slug: row.slug, name: row.name, muscleGroup: row.muscle_group, target: row.target_muscle,
    equipment: row.equipment, movement: row.movement_pattern, formTip: row.form_tips ?? "",
    lastWeight: lastLoads.get(row.id) ?? 0, repsPerSide: perSideExercises.has(row.slug),
  }));
  const byId = new Map(catalog.map((exercise) => [exercise.id, exercise]));
  const days = (plan.data ?? []).filter((row) => row.day_of_week !== 0 || row.workout_day_exercises.length > 0).map<TrackingDay>((row) => {
    const index = (row.day_of_week + 6) % 7;
    return {
      databaseId: row.id, index, key: weekDays[index].toLowerCase(), day: weekDays[index], shortDay: weekDays[index].slice(0, 3),
      title: row.title, duration: row.estimated_duration, focus: (row.muscle_groups as string[]).filter((group) => group !== "Core").join(" · "),
      intensity: row.block_type === "strength" ? "Heavy" : row.block_type === "deload" ? "Recovery" : "Volume",
      warmup: [],
      exercises: [...row.workout_day_exercises].sort((a, b) => a.sort_order - b.sort_order).flatMap((item) => {
        const exercise = byId.get(item.exercise_id);
        return exercise ? [{ ...exercise, slotId: item.slot_id ?? undefined, sets: item.sets, repMin: item.reps_min, repMax: item.reps_max,
          rest: item.rest_seconds, focus: exercise.target, secondary: [], kind: item.sort_order <= 2 ? "main" as const : "accessory" as const,
          goal: "hypertrophy" as const, previousBest: "", reason: "", mistake: "", variants: [] }] : [];
      }),
    };
  }).sort((a, b) => a.index - b.index);

  return {
    today, days, catalog, sessions, weights: (weight.data ?? []).map(toWeighIn),
    weightUnit: normalizeWeightUnit(preferences.data?.units), autoRest: preferences.data?.auto_start_rest_timer ?? true,
    planError: setupError || (plan.error || exercises.error ? "The weekly plan could not load." : ""),
    weightError: weight.error ? "Weigh-ins could not load." : "",
    activityAvailable: !activity.error,
    customPlan: days.length > 0 && !oldDefault && days.map((day) => day.title).join("/") !== "Push Strength + Biceps/Light Shoulders & Core/Pull Strength/Push Volume/Pull Volume/Legs",
  };
}

export type TrackingData = Awaited<ReturnType<typeof getTrackingData>>;
