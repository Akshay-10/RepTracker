import type { WorkoutDay, WorkoutExercise } from "./types";

export type WeighIn = { id: string; date: string; kg: number };
export type WeightRow = { id: string; measured_on: string; weight_kg: string | number };

export function toWeighIn(row: WeightRow): WeighIn {
  return { id: row.id, date: row.measured_on, kg: Number(row.weight_kg) };
}

const zone = "Asia/Kolkata";
const dateFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });

export function trackingDate(now = new Date()) {
  return dateFormatter.format(now);
}

export function shiftDate(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function weekStart(date: string) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return shiftDate(date, -((day + 6) % 7));
}

export function shortDate(date: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) {
  return new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}

export const weekDays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export type ExerciseOption = Pick<WorkoutExercise, "id" | "name" | "equipment" | "target" | "muscleGroup" | "movement" | "formTip" | "lastWeight"> & { slug: string; repsPerSide: boolean };
export type TrackingDay = WorkoutDay & { databaseId: string; index: number };
export type TrackingSession = { id: string; dayId: string; status: "active" | "completed"; date: string };

const swaps = [
  ["barbell-bench-press", "flat-db-press", "machine-chest-press", "decline-db-press"],
  ["incline-db-press", "incline-machine-press", "barbell-bench-press"],
  ["low-high-cable-fly", "pec-deck"],
  ["seated-db-shoulder-press", "machine-shoulder-press"],
  ["cable-lateral-raise", "machine-lateral-raise"],
  ["reverse-pec-deck", "face-pull"],
  ["rope-pushdown", "overhead-cable-extension", "skull-crusher"],
  ["wide-lat-pulldown", "neutral-lat-pulldown", "close-grip-pulldown", "pull-up"],
  ["seated-cable-row", "chest-supported-row", "single-arm-db-row"],
  ["ez-bar-curl", "preacher-curl", "incline-db-curl", "hammer-curl", "cable-curl"],
  ["leg-press", "hack-squat", "goblet-squat"],
  ["walking-lunge", "bulgarian-split-squat"],
  ["romanian-deadlift", "dumbbell-rdl"],
  ["wall-slide", "wall-angel"],
  ["band-external-rotation", "side-lying-db-external-rotation"],
  ["scapular-push-up", "wall-scapular-push-up"],
  ["barbell-hip-thrust", "dumbbell-glute-bridge"],
  ["leg-extension", "single-leg-extension"],
  ["seated-leg-curl", "lying-leg-curl"],
  ["standing-calf-raise", "seated-calf-raise"],
  ["cable-crunch", "hanging-knee-raise", "reverse-crunch"],
  ["cable-wood-chop", "pallof-press"],
  ["bird-dog", "dead-bug"],
];

export const perSideExercises = new Set(["single-arm-db-row", "cable-lateral-raise", "walking-lunge", "bulgarian-split-squat",
  "single-leg-extension", "cable-wood-chop", "pallof-press", "bird-dog", "dead-bug", "band-external-rotation", "side-lying-db-external-rotation"]);

export function exerciseAlternatives(original: ExerciseOption | undefined, catalog: ExerciseOption[], used: Set<string>, selectedId = original?.id) {
  if (!original) return [];
  const compatible = new Set(swaps.filter((group) => group.includes(original.slug)).flat());
  return catalog.filter((option) => (option.id === original.id || compatible.has(option.slug)) && option.id !== selectedId && !used.has(option.id));
}

export function swapWorkoutExercise(exercise: WorkoutExercise, replacement: ExerciseOption): WorkoutExercise {
  return {
    ...exercise, ...replacement, originalExerciseId: exercise.originalExerciseId ?? exercise.id,
    focus: replacement.target, secondary: [], previousBest: "", mistake: "", variants: [], selectedVariant: undefined,
  };
}
