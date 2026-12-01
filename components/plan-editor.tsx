"use client";

import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { WorkoutDay, WorkoutExercise } from "@/lib/types";
import { isAbsExercise, validatePlanDay, type PlanDayInput, type PlanExerciseInput } from "@/lib/workout-plan";
import { createClient } from "@/utils/supabase/client";

const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function PlanEditor({ day, catalog, occupiedDays, onClose, onSaved }: {
  day: WorkoutDay; catalog: WorkoutExercise[]; occupiedDays: string[]; onClose: () => void; onSaved: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState(day.title);
  const [dayOfWeek, setDayOfWeek] = useState(days.indexOf(day.day));
  const [duration, setDuration] = useState(day.duration);
  const initial = day.exercises.map((item) => ({ exerciseId: item.id, sets: item.sets, repMin: item.repMin, repMax: item.repMax, rest: item.rest }));
  const [exercises, setExercises] = useState<PlanExerciseInput[]>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { dialog.current?.showModal(); }, []);
  const isAbs = (item: PlanExerciseInput) => isAbsExercise(catalog.find((entry) => entry.id === item.exerciseId) ?? { target: "" });
  const main = exercises.filter((item) => !isAbs(item));
  const abs = exercises.filter(isAbs);
  const patch = (id: string, update: Partial<PlanExerciseInput>) => setExercises((items) => items.map((item) => item.exerciseId === id ? { ...item, ...update } : item));
  const add = (core: boolean) => {
    const item = catalog.find((entry) => isAbsExercise(entry) === core && !exercises.some((row) => row.exerciseId === entry.id));
    if (!item) return;
    const next = { exerciseId: item.id, sets: item.sets, repMin: item.repMin, repMax: item.repMax, rest: item.rest };
    setExercises((items) => [...items.filter((row) => !isAbs(row)), ...(!core ? [next] : []), ...items.filter(isAbs), ...(core ? [next] : [])]);
  };
  const move = (index: number, direction: number) => {
    const next = [...main];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    setExercises([...next, ...abs]);
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const input: PlanDayInput = { title: title.trim(), dayOfWeek, duration, exercises: [...main, ...abs] };
    const invalid = validatePlanDay(input, catalog);
    if (invalid) { setError(invalid); return; }
    setSaving(true); setError("");
    try {
      const { error } = await createClient().rpc("update_workout_plan_day", { p_day_id: day.databaseId, p_plan: input })
        .abortSignal(AbortSignal.timeout(15000));
      if (error) throw new Error(error.message);
      onSaved();
    } catch (error) { setError(error instanceof Error ? error.message : "Could not save your plan. Please try again."); setSaving(false); }
  };
  const exerciseRow = (item: PlanExerciseInput, index: number, core: boolean) => <fieldset className={`plan-edit-exercise ${core ? "abs-slot" : ""}`} key={item.exerciseId} disabled={saving}>
    <legend>{core ? "Daily abs finisher" : `Exercise ${index + 1}`}</legend>
    <div className="plan-edit-exercise-top">
      <label>Exercise<select value={item.exerciseId} onChange={(event) => patch(item.exerciseId, { exerciseId: event.target.value })}>
        {catalog.filter((entry) => isAbsExercise(entry) === core && (entry.id === item.exerciseId || !exercises.some((row) => row.exerciseId === entry.id))).map((entry) => <option key={entry.id} value={entry.id}>{entry.name} · {entry.equipment}</option>)}
      </select></label>
      {!core && <div className="plan-edit-order">
        <button type="button" className="icon-button" aria-label={`Move exercise ${index + 1} up`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={16} /></button>
        <button type="button" className="icon-button" aria-label={`Move exercise ${index + 1} down`} disabled={index === main.length - 1} onClick={() => move(index, 1)}><ArrowDown size={16} /></button>
        <button type="button" className="icon-button" aria-label={`Remove exercise ${index + 1}`} disabled={main.length === 1} onClick={() => setExercises((items) => items.filter((row) => row.exerciseId !== item.exerciseId))}><Trash2 size={16} /></button>
      </div>}
    </div>
    <div className="plan-edit-dose">
      <label>Sets<input type="number" inputMode="numeric" min="1" max="10" required value={item.sets} onChange={(event) => patch(item.exerciseId, { sets: Number(event.target.value) })} /></label>
      <label>Min reps<input type="number" inputMode="numeric" min="1" max="100" required value={item.repMin} onChange={(event) => patch(item.exerciseId, { repMin: Number(event.target.value) })} /></label>
      <label>Max reps<input type="number" inputMode="numeric" min={item.repMin} max="100" required value={item.repMax} onChange={(event) => patch(item.exerciseId, { repMax: Number(event.target.value) })} /></label>
      <label>Rest (sec)<input type="number" inputMode="numeric" min="15" max="600" required value={item.rest} onChange={(event) => patch(item.exerciseId, { rest: Number(event.target.value) })} /></label>
    </div>
  </fieldset>;

  return <dialog ref={dialog} className="plan-editor" aria-labelledby="plan-editor-title" onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}>
    <form onSubmit={(event) => void save(event)}>
      <header><div><p className="eyebrow">MAKE IT YOURS</p><h2 id="plan-editor-title">Edit workout</h2></div><button type="button" className="icon-button" disabled={saving} onClick={onClose} aria-label="Close workout editor"><X size={20} /></button></header>
      <p className="plan-edit-intro">Up to 5 main exercises + 1 abs finisher. Changes apply to new sessions; a workout already in progress keeps its original exercises.</p>
      <fieldset className="plan-edit-info" disabled={saving}>
        <label className="plan-edit-title">Workout name<input required maxLength={80} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <label>Training day<select value={dayOfWeek} onChange={(event) => setDayOfWeek(Number(event.target.value))}>{days.map((name, index) => <option key={name} value={index} disabled={name !== day.day && occupiedDays.includes(name)}>{name}{name !== day.day && occupiedDays.includes(name) ? " (scheduled)" : ""}</option>)}</select></label>
        <label>Duration (min)<input type="number" inputMode="numeric" required min="15" max="180" value={duration} onChange={(event) => setDuration(Number(event.target.value))} /></label>
      </fieldset>
      <div className="plan-edit-section-title"><h3>Main exercises</h3><span>{main.length} / 5</span></div>
      {main.map((item, index) => exerciseRow(item, index, false))}
      {main.length < 5 && <button type="button" className="button button-secondary" disabled={saving} onClick={() => add(false)}><Plus size={16} /> Add exercise</button>}
      <div className="plan-edit-section-title"><h3>Abs</h3><span>Every training day</span></div>
      {abs.map((item, index) => exerciseRow(item, index, true))}
      {abs.length === 0 && <button type="button" className="button button-secondary" disabled={saving} onClick={() => add(true)}><Plus size={16} /> Add abs finisher</button>}
      {error && <p className="plan-edit-error" role="alert">{error}</p>}
      <footer><button type="button" className="button button-secondary" disabled={saving} onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled={saving}>{saving ? "Saving workout…" : "Save workout"}</button></footer>
    </form>
  </dialog>;
}
