"use client";

import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock3,
  Dumbbell,
  Flame,
  Heart,
  Minus,
  Pause,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  X,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import type {
  ExerciseVariant,
  LoggedSet,
  WorkoutExercise,
} from "@/lib/types";
import { suggestVariation } from "@/lib/variation-engine";
import { useWorkoutDraft } from "@/components/use-workout-draft";
import { restSeconds } from "@/lib/workout-draft";
import { ProgressRing } from "@/components/ui";
import { createClient } from "@/utils/supabase/client";
import {
  displayLoadInput,
  displayVolume,
  displayWeight,
  kgToUnit,
  unitToKg,
  type WeightUnit,
} from "@/lib/units";

function SetNumberInput({ value, onValue, ...props }: {
  value: number; onValue: (value: number) => void; id: string;
  "aria-label": string; inputMode: "decimal" | "numeric";
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const decimal = props.inputMode === "decimal";
  const pattern = decimal ? /^\d*(?:\.\d*)?$/ : /^\d*$/;
  const commit = (raw: string) => {
    const next = raw.replace(/,/g, ".");
    if (!pattern.test(next)) return;
    setText(next);
    // Keep a partial value such as `27.` visible while the athlete finishes typing.
    if (next !== "" && next !== ".") onValue(Number(next));
  };
  return <input {...props} type="text" autoComplete="off" spellCheck={false}
    value={editing ? text : String(value)}
    onFocus={(event) => { setText(String(value)); setEditing(true); event.target.select(); }}
    onChange={(event) => commit(event.currentTarget.value)}
    onPaste={(event) => {
      const pasted = event.clipboardData.getData("text").trim();
      const input = event.currentTarget;
      const next = `${input.value.slice(0, input.selectionStart ?? input.value.length)}${pasted}${input.value.slice(input.selectionEnd ?? input.value.length)}`;
      if (!pattern.test(next.replace(/,/g, "."))) event.preventDefault();
    }}
    onBlur={() => { if (text === "" || text === ".") onValue(0); setEditing(false); }}
  />;
}

function FinishConfirmation({ completed, total, saving, onCancel, onConfirm }: {
  completed: number; total: number; saving: boolean; onCancel: () => void; onConfirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="finish-dialog" aria-labelledby="finish-title" onCancel={(event) => {
    event.preventDefault(); if (!saving) onCancel();
  }}>
    <CheckCircle2 size={28} />
    <h2 id="finish-title">Finish this workout?</h2>
    <p>{completed} of {total} sets completed.{completed < total ? " Unchecked sets won’t count toward your progress." : " All planned sets are complete."}</p>
    <div>
      <button className="button button-secondary" disabled={saving} onClick={onCancel}>Keep training</button>
      <button className="button button-primary" disabled={saving} onClick={onConfirm}>{saving ? "Saving…" : "Save & finish"}</button>
    </div>
  </dialog>;
}

function RestartConfirmation({ saving, onCancel, onConfirm }: { saving: boolean; onCancel: () => void; onConfirm: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="finish-dialog" aria-labelledby="restart-title" onCancel={(event) => { event.preventDefault(); if (!saving) onCancel(); }}>
    <h2 id="restart-title">Start a fresh session?</h2>
    <p>This session will be kept as unfinished. Your new session starts with all sets unchecked and a new timer.</p>
    <div><button className="button button-secondary" disabled={saving} onClick={onCancel}>Keep training</button><button className="button button-primary" disabled={saving} onClick={onConfirm}>{saving ? "Starting…" : "Start fresh"}</button></div>
  </dialog>;
}

function secondsLabel(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${rest.toString().padStart(2, "0")}`;
}

function formatPreviousBest(value: string, unit: WeightUnit) {
  const match = value.match(/^([\d.]+)\s*kg\s*×\s*(\d+)/i);
  if (!match) return value;
  return `${displayWeight(Number(match[1]), unit)} × ${match[2]}`;
}

function playTimerCue() {
  try {
    type WindowWithAudio = Window & {
      webkitAudioContext?: typeof window.AudioContext;
    };
    const AudioContextClass =
      window.AudioContext ||
      (window as WindowWithAudio).webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = 740;
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.12, context.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.45);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.5);
    window.setTimeout(() => void context.close(), 700);
  } catch {
    // Browser audio can be blocked. The visual timer still completes.
  }
}

function RestTimer({
  seconds,
  total,
  active,
  onToggle,
  onChange,
  onClose,
}: {
  seconds: number;
  total: number;
  active: boolean;
  onToggle: () => void;
  onChange: (value: number) => void;
  onClose: () => void;
}) {
  const percentage = total ? (seconds / total) * 100 : 0;

  return (
    <motion.div
      className="floating-timer"
      initial={{ opacity: 0, y: 18, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 18, scale: 0.96 }}
    >
      <ProgressRing
        value={percentage}
        size={62}
        label={secondsLabel(seconds)}
        sublabel="REST"
      />
      <div className="timer-copy">
        <span>REST TIMER</span>
        <strong>{seconds > 0 ? "Rest between sets" : "Ready for your next set"}</strong>
        <small>{seconds > 0 ? "Take a breath before your next set." : "Start when you feel ready."}</small>
      </div>
      <div className="timer-controls">
        <button onClick={() => onChange(Math.max(0, seconds - 15))}>−15</button>
        <button className="timer-play" onClick={onToggle} aria-label={active ? "Pause timer" : "Start timer"}>
          {active ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <button onClick={() => onChange(seconds + 15)}>+15</button>
        <button className="timer-close" onClick={onClose} aria-label="Close timer">
          <X size={15} />
        </button>
      </div>
    </motion.div>
  );
}

function VariationSheet({
  exercise,
  selected,
  mode,
  avoided,
  equipment,
  weekNumber,
  onSelect,
  onClose,
}: {
  exercise: WorkoutExercise;
  selected: string;
  mode: "stable" | "moderate" | "high";
  avoided: string[];
  equipment: string[];
  weekNumber: number;
  onSelect: (variant: ExerciseVariant | null) => void;
  onClose: () => void;
}) {
  const suggestion = suggestVariation(exercise, {
    mode,
    avoided,
    equipment,
    weekNumber,
  });
  const current: ExerciseVariant = {
    name: exercise.name,
    angle: exercise.focus,
    equipment: exercise.equipment,
    jointStress: "moderate",
  };

  return (
    <>
      <motion.button
        className="sheet-backdrop"
        aria-label="Close variation picker"
        onClick={onClose}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
      />
      <motion.aside
        className="variation-sheet"
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%" }}
        transition={{ type: "spring", stiffness: 260, damping: 28 }}
      >
        <div className="sheet-header">
          <div>
            <p className="eyebrow">SMART VARIATIONS</p>
            <h2>Swap movement</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>
        <div className="swap-context">
          <span>Replacing</span>
          <strong>{exercise.name}</strong>
          <small>{exercise.movement} · {exercise.target}</small>
        </div>
        <div className="variation-options">
          {[current, ...exercise.variants].map((item) => {
            const recommended = item.name === suggestion.variant.name;
            const checked = item.name === selected;
            return (
              <button
                className={`${checked ? "selected" : ""} ${recommended ? "recommended" : ""}`}
                onClick={() => onSelect(item.name === exercise.name ? null : item)}
                key={item.name}
              >
                <span className="variation-radio">
                  {checked && <Check size={13} />}
                </span>
                <span className="variation-option-copy">
                  <span>
                    <strong>{item.name}</strong>
                    {recommended && <em><Sparkles size={11} /> BEST MATCH</em>}
                  </span>
                  <small>{item.angle} · {item.equipment}</small>
                  {recommended && (
                    <p>
                      {suggestion.reason}
                    </p>
                  )}
                </span>
                <span className={`stress stress-${item.jointStress}`}>
                  {item.jointStress} stress
                </span>
              </button>
            );
          })}
        </div>
        <div className="sheet-safety">
          <ShieldCheck size={17} />
          <p>
            Swaps preserve the movement pattern and target muscle. Main lifts stay
            stable during your 4–6 week block.
          </p>
        </div>
      </motion.aside>
    </>
  );
}

function ExerciseCard({
  exercise,
  index,
  sets,
  selectedVariant,
  weightUnit,
  onUnitChange,
  defaultOpen,
  onSetChange,
  onComplete,
  onOpenVariations,
  onFeedback,
}: {
  exercise: WorkoutExercise;
  index: number;
  sets: LoggedSet[];
  selectedVariant?: ExerciseVariant;
  weightUnit: WeightUnit;
  onUnitChange: (unit: WeightUnit) => void;
  defaultOpen: boolean;
  onSetChange: (setNumber: number, field: "weight" | "reps", value: number) => void;
  onComplete: (setNumber: number) => void;
  onOpenVariations: () => void;
  onFeedback: (type: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [feedback, setFeedback] = useState<string | null>(null);
  const completeCount = sets.filter((set) => set.completed).length;
  const complete = completeCount === exercise.sets;
  const displayName = selectedVariant?.name ?? exercise.name;
  const [feedbackSaving, setFeedbackSaving] = useState(false);
  const reportFeedback = async (type: string, message: string) => {
    setFeedbackSaving(true);
    try { await onFeedback(type); setFeedback(message); }
    catch { setFeedback("Could not save feedback. Please try again."); }
    finally { setFeedbackSaving(false); }
  };

  return (
    <motion.article
      className={`exercise-card ${complete ? "exercise-complete" : ""}`}
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index * 0.035, 0.2) }}
    >
      <button className="exercise-summary" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="exercise-index">
          {complete ? <Check size={16} /> : String(index + 1).padStart(2, "0")}
        </span>
        <span className="exercise-title">
          <span>
            {exercise.kind === "main" && <em className="anchor-label">ANCHOR</em>}
            {selectedVariant && <em className="rotated-label">ROTATED</em>}
          </span>
          <strong>{displayName}</strong>
          <small>{exercise.target} · {exercise.focus}</small>
        </span>
        <span className="exercise-dose">
          <strong>{exercise.sets} × {exercise.repMin}–{exercise.repMax}</strong>
          <small>{secondsLabel(exercise.rest)} rest</small>
        </span>
        <span className="exercise-progress">
          {completeCount}/{exercise.sets}
        </span>
        {open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            className="exercise-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.24 }}
          >
            <div className="logging-context">
              <span>Target <strong>{exercise.repMin}–{exercise.repMax} reps</strong> · {secondsLabel(exercise.rest)} rest</span>
              <div className="exercise-log-tools">
                <div className="workout-units" role="group" aria-label={`${displayName} weight unit`}>
                  {(["kg", "lb"] as const).map((value) => <button key={value} aria-pressed={weightUnit === value} onClick={() => onUnitChange(value)}>{value === "lb" ? "lbs" : "kg"}</button>)}
                </div>
                <button onClick={onOpenVariations}><ArrowLeftRight size={15} /> Swap</button>
              </div>
            </div>
            <p className="last-performance">Recent best set: <strong>{formatPreviousBest(exercise.previousBest, weightUnit)}</strong></p>

            <div className="set-table">
              <div className="set-table-head">
                <span>SET</span>
                <span>WEIGHT · {weightUnit.toUpperCase()}</span>
                <span>REPS</span>
                <span>STATUS</span>
              </div>
              {sets.map((set) => {
                const weightInputId = `${exercise.id}-${set.setNumber}-weight`;
                const repsInputId = `${exercise.id}-${set.setNumber}-reps`;
                const weightStep = weightUnit === "lb" ? 5 : 2.5;

                return (
                  <div
                    className={`set-row ${set.completed ? "done" : ""}`}
                    key={set.setNumber}
                  >
                    <span className="set-number">
                      {set.setNumber}
                    </span>
                    <div className="set-field">
                      <label className="set-field-label" htmlFor={weightInputId}>
                        Weight <em>{weightUnit.toUpperCase()}</em>
                      </label>
                      <div className="stepper">
                        <button
                          onClick={() => onSetChange(set.setNumber, "weight", Math.max(0, kgToUnit(set.weight, weightUnit) - weightStep))}
                          aria-label={`Decrease ${displayName} set ${set.setNumber} weight by ${weightStep} ${weightUnit}`}
                        >
                          <Minus size={14} />
                        </button>
                        <SetNumberInput
                          id={weightInputId}
                          aria-label={`${displayName} set ${set.setNumber} weight in ${weightUnit}`}
                          inputMode="decimal"
                          value={Number(displayLoadInput(set.weight, weightUnit))}
                          onValue={(value) => onSetChange(set.setNumber, "weight", value)}
                        />
                        <button
                          onClick={() => onSetChange(set.setNumber, "weight", kgToUnit(set.weight, weightUnit) + weightStep)}
                          aria-label={`Increase ${displayName} set ${set.setNumber} weight by ${weightStep} ${weightUnit}`}
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    </div>
                    <div className="set-field">
                      <label className="set-field-label" htmlFor={repsInputId}>
                        Reps
                      </label>
                      <div className="stepper reps-stepper">
                        <button
                          onClick={() => onSetChange(set.setNumber, "reps", Math.max(0, set.reps - 1))}
                          aria-label={`Decrease ${displayName} set ${set.setNumber} reps`}
                        >
                          <Minus size={14} />
                        </button>
                        <SetNumberInput
                          id={repsInputId}
                          aria-label={`${displayName} set ${set.setNumber} reps`}
                          inputMode="numeric"
                          value={set.reps}
                          onValue={(value) => onSetChange(set.setNumber, "reps", value)}
                        />
                        <button
                          onClick={() => onSetChange(set.setNumber, "reps", set.reps + 1)}
                          aria-label={`Increase ${displayName} set ${set.setNumber} reps`}
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    </div>
                    <motion.button
                      whileTap={{ scale: 0.92 }}
                      className={`complete-set ${set.completed ? "done" : ""}`}
                      onClick={() => onComplete(set.setNumber)}
                      aria-pressed={set.completed}
                      disabled={!set.completed && set.reps < 1}
                      aria-label={set.completed ? `Mark ${displayName} set ${set.setNumber} incomplete` : `Complete ${displayName} set ${set.setNumber}`}
                    >
                      {set.completed ? <Check size={17} /> : <span>Complete</span>}
                    </motion.button>
                  </div>
                );
              })}
            </div>
            <div className="exercise-footer">
              <p><Zap size={14} /> {exercise.formTip}</p>
            </div>
            <details className="exercise-details">
              <summary>Exercise guidance & preferences</summary>
              <p>{exercise.reason}</p>
              <div className="exercise-tools">
                <button disabled={feedbackSaving} onClick={() => void reportFeedback("keep_next_week", "Saved to your favorites.")}><Heart size={15} /> Keep next week</button>
                <button disabled={feedbackSaving} onClick={() => void reportFeedback("avoid", "Added to your avoid list.")}><ThumbsDown size={15} /> Avoid exercise</button>
                <button disabled={feedbackSaving} className="pain-button" onClick={() => void reportFeedback("pain", "Pain flag saved. Stop this movement if it hurts.")}><AlertTriangle size={15} /> Report pain</button>
              </div>
              {feedback && <p role="status">{feedback}</p>}
            </details>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.article>
  );
}

export function WorkoutExperience({
  userId,
  workout: plannedWorkout,
  variationMode,
  avoidedExercises,
  equipment,
  weightUnit,
  includeWarmup,
  autoStartRestTimer,
  restTimerSound,
}: {
  userId: string;
  workout: import("@/lib/types").WorkoutDay;
  variationMode: "stable" | "moderate" | "high";
  avoidedExercises: string[];
  equipment: string[];
  weightUnit: WeightUnit;
  includeWarmup: boolean;
  autoStartRestTimer: boolean;
  restTimerSound: boolean;
}) {
  const router = useRouter();
  const [weekNumber] = useState(() => {
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 1);
    return Math.max(1, Math.ceil((now.getTime() - start.getTime()) / 604_800_000));
  });
  const { draft, ready, saving, finishing, localError, error, restored, store } = useWorkoutDraft(userId, plannedWorkout, weightUnit);
  const workout = draft?.workout ?? plannedWorkout;
  const [variationExercise, setVariationExercise] = useState<WorkoutExercise | null>(null);
  const [warmupOpen, setWarmupOpen] = useState(false);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [syncError, setSyncError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const unit = weightUnit;
  const lastCue = useRef<number | null>(null);
  const loggedSets = draft?.sets ?? {};
  const selectedVariants = draft?.variants ?? {};
  const warmupDone = draft?.warmupDone ?? false;
  const completeSets = Object.values(loggedSets).flat().filter((set) => set.completed).length;
  const totalSets = Object.values(loggedSets).flat().length;
  const progress = totalSets ? Math.round(completeSets / totalSets * 100) : 0;
  const seconds = draft ? restSeconds(draft.rest, now) : 0;
  const elapsed = draft ? Math.max(0, Math.floor(((draft.finishedAt ?? now) - draft.startedAt) / 1000)) : 0;
  const dirty = Boolean(draft && draft.revision > draft.syncedRevision);

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);
  useEffect(() => {
    const end = draft?.rest.endsAt;
    if (end && seconds === 0 && lastCue.current !== end) {
      lastCue.current = end;
      if (restTimerSound && now - end < 3000) playTimerCue();
    }
  }, [draft?.rest.endsAt, seconds, restTimerSound, now]);

  const setValue = (exerciseId: string, setNumber: number, field: "weight" | "reps", value: number) => {
    if (!Number.isFinite(value)) return;
    const unit = draft?.units[exerciseId] ?? weightUnit;
    const nextValue = field === "weight"
      ? Math.min(99999, Number(unitToKg(Math.max(0, value), unit).toFixed(5)))
      : Math.min(1000, Math.max(0, Math.round(value)));
    store.update((current) => ({ ...current, sets: { ...current.sets,
      [exerciseId]: current.sets[exerciseId].map((set) => set.setNumber === setNumber
        ? { ...set, [field]: nextValue, completed: field === "reps" && nextValue === 0 ? false : set.completed } : set),
    }}));
  };

  const toggleComplete = (exercise: WorkoutExercise, setNumber: number) => {
    store.update((current) => {
      const set = current.sets[exercise.id].find((item) => item.setNumber === setNumber)!;
      if (!set.completed && set.reps < 1) return current;
      return { ...current,
        rest: !set.completed && autoStartRestTimer
          ? { endsAt: Date.now() + exercise.rest * 1000, remaining: exercise.rest, total: exercise.rest }
          : current.rest,
        sets: { ...current.sets, [exercise.id]: current.sets[exercise.id].map((item) =>
          item.setNumber === setNumber ? { ...item, completed: !item.completed } : item) },
      };
    });
  };

  const saveFeedback = async (
    exercise: WorkoutExercise,
    feedbackType: string,
  ) => {
    const supabase = createClient();
    const { data: authData } = await supabase.auth.getClaims();
    const userId = authData?.claims?.sub;
    if (!userId) throw new Error("Sign in again to save feedback.");
    const { error } = await supabase.from("exercise_feedback").insert({
      user_id: userId,
      exercise_id: exercise.id,
      feedback_type: feedbackType,
    });
    if (error) throw error;

    const preferenceField =
      feedbackType === "avoid"
        ? "exercises_to_avoid"
        : feedbackType === "pain"
          ? "injuries_or_pain"
          : feedbackType === "keep_next_week"
            ? "favorite_exercises"
            : null;
    if (!preferenceField) return;

    const selectedName = selectedVariants[exercise.id]?.name ?? exercise.name;
    const preferenceValue =
      feedbackType === "pain" ? `${selectedName}: pain reported` : selectedName;
    const { data: preferences } = await supabase
      .from("user_preferences")
      .select(preferenceField)
      .eq("user_id", userId)
      .maybeSingle();
    const preferenceRow = preferences as unknown as Record<string, unknown> | null;
    const currentValues = Array.isArray(preferenceRow?.[preferenceField])
      ? (preferenceRow[preferenceField] as string[])
      : [];
    if (!currentValues.includes(preferenceValue)) {
      const { error: preferenceError } = await supabase
        .from("user_preferences")
        .update({
          [preferenceField]: [...currentValues, preferenceValue],
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", userId);
      if (preferenceError) throw preferenceError;
    }
  };

  const saveVariation = async (
    exercise: WorkoutExercise,
    choice: ExerciseVariant | null,
  ) => {
    if (!exercise.slotId || !workout.databaseId) return;
    const supabase = createClient();
    const { data: authData } = await supabase.auth.getClaims();
    const userId = authData?.claims?.sub;
    if (!userId) return;
    const todayKey = new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: "Asia/Kolkata",
    }).format(new Date());
    const indiaToday = new Date(`${todayKey}T00:00:00+05:30`);
    const dayName = new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      timeZone: "Asia/Kolkata",
    }).format(indiaToday);
    const dayIndex = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].indexOf(dayName);
    const distance = dayIndex === 0 ? 6 : dayIndex - 1;
    const week = new Date(indiaToday.getTime() - distance * 86_400_000);
    const weekStart = new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: "Asia/Kolkata",
    }).format(week);
    if (!choice) {
      const { error } = await supabase
        .from("selected_workout_variations")
        .delete()
        .eq("user_id", userId)
        .eq("slot_id", exercise.slotId)
        .eq("week_start_date", weekStart);
      if (error) setSyncError(error.message);
      return;
    }
    if (!choice.id) return;
    const { error } = await supabase
      .from("selected_workout_variations")
      .upsert(
        {
          user_id: userId,
          workout_day_id: workout.databaseId,
          slot_id: exercise.slotId,
          exercise_variant_id: choice.id,
          week_start_date: weekStart,
          reason: `User selected ${choice.name} from compatible live variations.`,
          source: "user_selected",
        },
        { onConflict: "user_id,slot_id,week_start_date" },
      );
    if (error) setSyncError(error.message);
  };

  const finishWorkout = async () => {
    try {
      await store.finish();
      setConfirmFinish(false);
      router.refresh();
    } catch { setConfirmFinish(false); }
  };

  if (!ready || !draft) return <div className="workout-loading" role="status"><Dumbbell size={28} /><h1>Opening your workout</h1><p>Restoring your saved sets…</p></div>;

  if (draft.finishedAt) {
    return (
      <div className="workout-finished">
        <motion.div
          className="finish-mark"
          initial={{ scale: 0.4, rotate: -20 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ type: "spring", stiffness: 220, damping: 14 }}
        >
          <Check size={38} />
        </motion.div>
        <p className="eyebrow">SESSION COMPLETE</p>
        <h1>Workout saved.</h1>
        <p>
          You completed {completeSets} working sets and saved the session.
          Recovery starts now.
        </p>
        <div className="finish-stats">
          <span><strong>{Math.max(1, Math.round(elapsed / 60))}</strong><small>minutes</small></span>
          <span><strong>{completeSets}</strong><small>sets logged</small></span>
          <span><strong>{displayVolume(Object.values(loggedSets).flat().filter((set) => set.completed).reduce((sum, set) => sum + set.weight * set.reps, 0), unit)}</strong><small>volume</small></span>
        </div>
        <div className="finish-actions">
          <Link className="button button-primary" href="/dashboard">Back to dashboard</Link>
          <Link className="button button-secondary" href="/progress">View progress</Link>
          <button className="button button-quiet" onClick={store.startAnother}>Start another session</button>
        </div>
      </div>
    );
  }

  return (
    <div className={`workout-page ${draft.rest.total > 0 ? "has-rest-timer" : ""}`}>
      <header className="workout-header">
        <div className="workout-header-main">
          <div>
            <p className="eyebrow">{workout.day.toUpperCase()} · WORKOUT</p>
            <h1>{workout.title}</h1>
            <p>{workout.focus}</p>
          </div>
          <div className="workout-header-actions">
            <span><Clock3 size={15} /> {secondsLabel(elapsed)} elapsed</span>
            <span><Dumbbell size={15} /> {workout.exercises.length} movements</span>
            <Link className="text-link" href={`/plan?day=${plannedWorkout.databaseId}&edit=1`}>Edit future workouts</Link>
            <button className="text-link" disabled={finishing} onClick={() => setConfirmRestart(true)}>Start fresh</button>
          </div>
        </div>
        <div className="workout-progress-row">
          <div className="workout-progress-track">
            <motion.span
              animate={{ width: `${progress}%` }}
              transition={{ type: "spring", stiffness: 120, damping: 22 }}
            />
          </div>
          <strong>{completeSets} / {totalSets} SETS</strong>
          <span>{progress}%</span>
        </div>
      </header>

      <div className="workout-save-status" role="status" aria-live="polite">
        <span className={error || localError ? "save-warning" : ""}>
          {error || localError ? <AlertTriangle size={16} /> : <ShieldCheck size={16} />}
          {localError ? (dirty ? "Browser backup unavailable. Keep this tab open until synced." : "Cloud saved · browser backup unavailable")
            : saving ? "Saved locally · syncing…"
            : error ? (draft.revision > 0 ? "Saved locally · sync pending" : "Cloud unavailable · local backup ready")
            : dirty ? "Saved on this device" : draft.revision > 0 ? "All changes saved" : "Your sets save automatically"}
        </span>
        {(error || dirty) && <button disabled={saving} onClick={() => void store.sync().catch(() => {})}>Retry sync</button>}
      </div>
      {error && <p className="resume-note save-error" role="alert">{error}</p>}
      {restored && draft.revision > 0 && <p className="resume-note">Session restored from {new Date(draft.startedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · continue from your last set, or start fresh.</p>}
      {includeWarmup && <section className={`warmup-card ${warmupDone ? "done" : ""}`}>
        <button className="warmup-heading" aria-expanded={warmupOpen} onClick={() => setWarmupOpen(!warmupOpen)}>
          <span className="warmup-icon"><Flame size={18} /></span>
          <span>
            <span><strong>{warmupDone ? "Warm-up complete" : "Warm-up"}</strong>{warmupDone && <Check size={16} />}</span>
            <small>8–10 minutes · Keep 3+ reps in reserve</small>
          </span>
          {warmupOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>
        <AnimatePresence initial={false}>
          {warmupOpen && (
            <motion.div
              className="warmup-body"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
            >
              <div>
                {workout.warmup.map((item) => (
                  <p key={item}><CheckCircle2 size={15} /> {item}</p>
                ))}
              </div>
              <button
                className={`button ${warmupDone ? "button-secondary" : "button-quiet"}`}
                onClick={() => { store.update((current) => ({ ...current, warmupDone: !current.warmupDone })); setWarmupOpen(false); }}
              >
                {warmupDone ? <><Check size={16} /> Warm-up done</> : "Mark complete"}
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </section>}

      <div className="exercise-list-heading">
        <div>
          <p className="eyebrow">WORKING SETS</p>
          <h2>Log your sets</h2>
        </div>
        <span>Enter your weight and reps, then tap the check.</span>
      </div>

      <fieldset className="exercise-list workout-fields" disabled={finishing}>
        {syncError && <div className="feedback-banner"><AlertTriangle size={15} />{syncError}<button onClick={() => setSyncError("")}><X size={13} /></button></div>}
        {workout.exercises.map((exercise, index) => (
          <ExerciseCard
            exercise={exercise}
            index={index}
            sets={loggedSets[exercise.id] ?? []}
            selectedVariant={selectedVariants[exercise.id]}
            weightUnit={draft.units[exercise.id] ?? weightUnit}
            onUnitChange={(nextUnit) => store.update((current) => ({ ...current, units: { ...current.units, [exercise.id]: nextUnit } }))}
            defaultOpen={index === Math.max(0, workout.exercises.findIndex((item) => loggedSets[item.id]?.some((set) => !set.completed)))}
            onSetChange={(setNumber, field, value) =>
              setValue(exercise.id, setNumber, field, value)
            }
            onComplete={(setNumber) => toggleComplete(exercise, setNumber)}
            onOpenVariations={() => setVariationExercise(exercise)}
            onFeedback={(type) => saveFeedback(exercise, type)}
            key={exercise.id}
          />
        ))}
      </fieldset>

      <div className="finish-workout-bar">
        <div>
          <span>SESSION PROGRESS</span>
          <strong>{completeSets} of {totalSets} working sets logged</strong>
        </div>
        <button
          className="button button-primary"
          onClick={() => setConfirmFinish(true)}
          disabled={completeSets === 0 || finishing}
        >
          <CheckCircle2 size={18} />
          {finishing ? "Saving workout…" : "Finish workout"}
        </button>
      </div>

      {confirmFinish && <FinishConfirmation completed={completeSets} total={totalSets} saving={finishing}
        onCancel={() => setConfirmFinish(false)} onConfirm={() => void finishWorkout()} />}
      {confirmRestart && <RestartConfirmation saving={finishing} onCancel={() => setConfirmRestart(false)}
        onConfirm={() => { void store.restart().then(() => { setConfirmRestart(false); setNow(Date.now()); router.refresh(); }).catch(() => setConfirmRestart(false)); }} />}

      <AnimatePresence>
        {draft.rest.total > 0 && (
          <RestTimer seconds={seconds} total={draft.rest.total} active={draft.rest.endsAt !== null && seconds > 0}
            onToggle={() => store.update((current) => ({ ...current, rest: { ...current.rest,
              remaining: seconds || current.rest.total,
              endsAt: current.rest.endsAt && seconds > 0 ? null : Date.now() + (seconds || current.rest.total) * 1000,
            } }))}
            onChange={(value) => store.update((current) => ({ ...current, rest: {
              total: Math.max(current.rest.total, value), remaining: value,
              endsAt: current.rest.endsAt !== null ? Date.now() + value * 1000 : null,
            } }))}
            onClose={() => store.update((current) => ({ ...current, rest: { endsAt: null, remaining: 0, total: 0 } }))}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {variationExercise && (
          <VariationSheet
            exercise={variationExercise}
            selected={selectedVariants[variationExercise.id]?.name ?? variationExercise.name}
            mode={variationMode}
            avoided={avoidedExercises}
            equipment={equipment}
            weekNumber={weekNumber}
            onSelect={(choice) => {
              void saveVariation(variationExercise, choice);
              store.update((current) => {
                const variants = { ...current.variants };
                if (choice) variants[variationExercise.id] = choice;
                else delete variants[variationExercise.id];
                return { ...current, variants };
              });
              setVariationExercise(null);
            }}
            onClose={() => setVariationExercise(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
