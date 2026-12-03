"use client";

import { ArrowLeft, Check, ChevronDown, Clock3, Pause, Play, RotateCcw, X } from "lucide-react";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { ExerciseSwap } from "@/components/exercise-swap";
import { useWorkoutDraft } from "@/components/use-workout-draft";
import { exerciseAlternatives, swapWorkoutExercise, type ExerciseOption } from "@/lib/tracking";
import type { WorkoutDay, WorkoutExercise } from "@/lib/types";
import { displayLoadInput, unitToKg, type WeightUnit } from "@/lib/units";
import { replaceDraftExercise, restSeconds, type RestState, type WorkoutDraft } from "@/lib/workout-draft";

export type TrackingLoggerProps = {
  userId: string; workout: WorkoutDay; catalog: ExerciseOption[]; unit: WeightUnit; activeSessionId?: string | null; autoRest: boolean;
  onClose: (draft: WorkoutDraft | null) => void; onFinish: (draft: WorkoutDraft) => void;
};

function SetInput({ value, onValue, decimal = false, ...props }: Omit<ComponentProps<"input">, "type" | "value" | "onChange"> & {
  value: string; onValue: (value: number) => void; decimal?: boolean;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  return <input {...props} type="text" inputMode={decimal ? "decimal" : "numeric"} value={editing ?? value}
    onFocus={(event) => { setEditing(value); event.currentTarget.select(); }} onBlur={() => setEditing(null)}
    onChange={(event) => {
      const next = event.target.value.replace(",", ".");
      if (!(decimal ? /^\d{0,5}(\.\d{0,2})?$/ : /^\d{0,4}$/).test(next)) return;
      const numeric = Number(next);
      if (next && (!Number.isFinite(numeric) || numeric > (decimal ? 99999 : 1000))) return;
      setEditing(next);
      if (next !== ".") onValue(numeric);
    }} />;
}

function Countdown({ rest, onChange }: { rest: RestState; onChange: (rest: RestState) => void }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (rest.endsAt === null) return;
    const tick = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(tick);
  }, [rest.endsAt]);
  const seconds = restSeconds(rest, now);
  const running = Boolean(rest.endsAt && seconds > 0);
  return (
    <div className="track-rest">
      <Clock3 size={17} /><strong>{seconds ? `Rest ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : "Rest complete"}</strong>
      <button type="button" className="track-icon-button" aria-label={running ? "Pause rest timer" : "Start rest timer"} onClick={() => {
        setNow(Date.now());
        onChange({ ...rest, remaining: seconds || rest.total, endsAt: running ? null : Date.now() + (seconds || rest.total) * 1000 });
      }}>{running ? <Pause size={16} /> : <Play size={16} />}</button>
      <button type="button" className="track-icon-button" aria-label="Dismiss rest timer" onClick={() => onChange({ endsAt: null, remaining: 0, total: 0 })}><X size={16} /></button>
    </div>
  );
}

export default function TrackingLogger({ userId, workout: planned, catalog, unit, activeSessionId, autoRest, onClose, onFinish }: TrackingLoggerProps) {
  const { draft, ready, saving, finishing, error, localError, restored, store } = useWorkoutDraft(userId, planned, unit, activeSessionId);
  const [open, setOpen] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<"finish" | "restart">("finish");
  const dialog = useRef<HTMLDialogElement>(null);
  const workout = draft?.workout ?? planned;
  const sets = Object.values(draft?.sets ?? {}).flat();
  const completed = sets.filter((set) => set.completed).length;
  const total = workout.exercises.reduce((sum, exercise) => sum + exercise.sets, 0);
  const defaultOpen = workout.exercises.find((exercise) => draft?.sets[exercise.id]?.some((set) => !set.completed)) ?? workout.exercises[0];
  const openId = open ?? defaultOpen?.originalExerciseId ?? defaultOpen?.id;
  const usedExercises = new Set(workout.exercises.map((exercise) => exercise.id));

  const updateSet = (exercise: WorkoutExercise, index: number, change: { weight?: number; reps?: number; completed?: boolean }) => {
    store.update((current) => ({ ...current, sets: { ...current.sets,
      [exercise.id]: current.sets[exercise.id].map((set, position) => position === index ? {
        ...set, ...change, completed: (change.reps ?? set.reps) > 0 && (change.completed ?? set.completed),
      } : set),
    }, rest: change.completed && autoRest ? { total: exercise.rest, remaining: exercise.rest, endsAt: Date.now() + exercise.rest * 1000 } : current.rest }));
  };

  const perform = async () => {
    try {
      if (confirmation === "restart") {
        await store.restart();
        setOpen(null);
      } else {
        await store.finish();
        const saved = store.getSnapshot().draft;
        if (saved?.finishedAt) {
          store.startAnother();
          onFinish(saved);
        }
      }
    } catch {
      // The store retains the draft and publishes the error for retry.
    } finally {
      dialog.current?.close();
    }
  };

  return <section className="track-card track-logger" aria-labelledby="logger-heading">
    <button className="track-link track-back" type="button" onClick={() => onClose(draft)} disabled={finishing}><ArrowLeft size={16} /> Weekly workouts</button>
    <div className="track-logger-title"><div><p>{workout.day}</p><h2 id="logger-heading">{workout.title}</h2></div><strong>{completed} / {total} sets</strong></div>
    <progress aria-label="Completed sets" value={completed} max={total || 1} />
    <div className="track-logger-status" role="status">{!ready ? "Opening workout…" : saving ? "Syncing sets…" : error ? "Sync pending" : restored || draft?.revision ? "All changes saved" : "Ready to log"}</div>
    {error && <div className="track-error" role="alert">{error} <button type="button" className="track-link" onClick={() => void store.sync().catch(() => {})}>Retry sync</button></div>}
    {localError && <p className="track-error" role="alert">Local storage is unavailable. Keep this tab open until your sets sync.</p>}
    {ready && draft && <fieldset className="track-set-list" aria-label="Exercises" disabled={finishing}>
      {workout.exercises.map((exercise, position) => {
        const exerciseSets = draft.sets[exercise.id] ?? [];
        const done = exerciseSets.filter((set) => set.completed).length;
        const slotId = exercise.originalExerciseId ?? exercise.id;
        const expanded = openId === slotId;
        const displayUnit = draft.units[exercise.id] ?? unit;
        const name = draft.variants[exercise.id]?.name ?? exercise.name;
        const alternatives = expanded && done === 0
          ? exerciseAlternatives(catalog.find((option) => option.id === slotId), catalog, usedExercises, exercise.id) : [];
        return <article key={slotId} className="track-set-card">
          <button className="track-set-summary" type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? "" : slotId)}>
            <span className="track-exercise-index">{done === exerciseSets.length && done > 0 ? <Check size={16} /> : position + 1}</span>
            <span><strong>{name}</strong><small>{exercise.sets} × {exercise.repMin}–{exercise.repMax} reps{exercise.repsPerSide ? " per side" : ""}</small></span>
            <ChevronDown className={expanded ? "is-open" : ""} size={17} />
          </button>
          {expanded && <div className="track-set-body">
            <div className="track-split"><span>{exercise.equipment}</span><div className="track-set-tools">
              {alternatives.length > 0 && <ExerciseSwap name={name} value={exercise.id} options={alternatives} showText onChange={(id) => {
                const option = alternatives.find((entry) => entry.id === id);
                if (!option) return;
                store.update((current) => replaceDraftExercise(current, exercise.id, swapWorkoutExercise(exercise, option)));
                setOpen(slotId);
              }} />}
              <div className="track-unit" role="group" aria-label={`${name} unit`}>
              {(["kg", "lb"] as const).map((option) => <button type="button" key={option} aria-pressed={displayUnit === option}
                onClick={() => { if (option !== displayUnit) store.update((current) => ({ ...current, units: { ...current.units, [exercise.id]: option } })); }}>{option}</button>)}
            </div></div></div>
            {exercise.formTip && <p className="track-form-tip">{exercise.formTip}</p>}
            <div className="track-set-grid track-set-labels"><span>Set</span><span>Weight ({displayUnit})</span><span>Reps</span><span>Done</span></div>
            {exerciseSets.map((set, index) => <div className="track-set-grid" key={`${exercise.id}:${set.setNumber}`}>
              <span>{set.setNumber}</span>
              <SetInput key={displayUnit} decimal aria-label={`${name} set ${set.setNumber} weight in ${displayUnit}`} value={displayLoadInput(set.weight, displayUnit)}
                onValue={(weight) => updateSet(exercise, index, { weight: unitToKg(weight, displayUnit) })} />
              <SetInput aria-label={`${name} set ${set.setNumber} reps`} value={String(set.reps)} onValue={(reps) => updateSet(exercise, index, { reps })} />
              <button className="track-check" type="button" aria-pressed={set.completed} disabled={set.reps <= 0}
                aria-label={`${set.completed ? "Uncheck" : "Complete"} ${name} set ${set.setNumber}`} onClick={() => { setOpen(slotId); updateSet(exercise, index, { completed: !set.completed }); }}><Check size={17} /></button>
            </div>)}
          </div>}
        </article>;
      })}
    </fieldset>}
    {draft && draft.rest.total > 0 && <Countdown rest={draft.rest} onChange={(rest) => store.update((current) => ({ ...current, rest }))} />}
    <div className="track-session-actions">
      {Boolean(draft?.revision) && <button type="button" className="track-link" disabled={finishing} onClick={() => { setConfirmation("restart"); dialog.current?.showModal(); }}><RotateCcw size={15} /> Start fresh</button>}
      <button type="button" className="track-button track-button-primary" disabled={!completed || finishing} onClick={() => { setConfirmation("finish"); dialog.current?.showModal(); }}>Finish workout <Check size={17} /></button>
    </div>
    <dialog className="track-dialog" ref={dialog} aria-labelledby="session-dialog-title" onCancel={(event) => { if (finishing) event.preventDefault(); }}>
      <div className="track-dialog-title"><h2 id="session-dialog-title">{confirmation === "finish" ? "Finish workout?" : "Start a fresh session?"}</h2></div>
      <p>{confirmation === "finish" ? `${completed} of ${total} sets will count toward this workout.` : "This session will be archived and a new one will open with all sets unchecked."}</p>
      <div className="track-dialog-actions"><button type="button" className="track-button track-button-outline" disabled={finishing} onClick={() => dialog.current?.close()}>Cancel</button><button type="button" className="track-button track-button-primary" disabled={finishing} onClick={() => void perform()}>{finishing ? "Saving…" : confirmation === "finish" ? "Save & finish" : "Start fresh"}</button></div>
    </dialog>
  </section>;
}
