import type { WorkoutExercise } from "./types";

export function isAbsExercise(exercise: Pick<WorkoutExercise, "target"> & { muscleGroup?: string }) {
  return /^(core|abs|abdominals)$/i.test(exercise.muscleGroup ?? "") || /abs|abdominal|oblique|core/i.test(exercise.target);
}

export type PlanExerciseInput = { exerciseId: string; sets: number; repMin: number; repMax: number; rest: number };
export type PlanDayInput = { title: string; dayOfWeek: number; duration: number; exercises: PlanExerciseInput[] };

export function validatePlanDay(input: PlanDayInput, catalog: WorkoutExercise[]) {
  if (!input.title?.trim() || input.title.length > 80) return "Enter a workout name of up to 80 characters.";
  if (!Number.isInteger(input.dayOfWeek) || input.dayOfWeek < 0 || input.dayOfWeek > 6) return "Choose a valid training day.";
  if (!Number.isInteger(input.duration) || input.duration < 15 || input.duration > 180) return "Duration must be 15–180 minutes.";
  if (!Array.isArray(input.exercises) || input.exercises.length < 2 || input.exercises.length > 6) return "Choose 1–5 main exercises and one abs exercise.";
  if (new Set(input.exercises.map((item) => item.exerciseId)).size !== input.exercises.length) return "An exercise can only appear once per workout.";
  let abs = 0;
  for (const item of input.exercises) {
    const exercise = catalog.find((entry) => entry.id === item.exerciseId);
    if (!exercise) return "Choose an exercise from the exercise library.";
    if (isAbsExercise(exercise)) abs += 1;
    if (!Number.isInteger(item.sets) || item.sets < 1 || item.sets > 10) return "Sets must be a whole number between 1 and 10.";
    if (!Number.isInteger(item.repMin) || !Number.isInteger(item.repMax) || item.repMin < 1 || item.repMax < item.repMin || item.repMax > 100) return "Reps must be 1–100, with the maximum at least the minimum.";
    if (!Number.isInteger(item.rest) || item.rest < 15 || item.rest > 600) return "Rest must be 15–600 seconds.";
  }
  if (abs !== 1 || input.exercises.length - abs > 5) return "Keep up to five main exercises and exactly one abs exercise.";
  return null;
}
