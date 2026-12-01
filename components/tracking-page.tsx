"use client";

import { ArrowLeftRight, ArrowRight, CalendarDays, Check, ChevronDown, Clock3, Dumbbell, Flame, LogOut, Scale, Target } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { TrackingWeight } from "@/components/tracking-weight";
import type { TrackingData } from "@/lib/tracking-data";
import { exerciseAlternatives, shiftDate, shortDate, trackingDate, weekDays, weekStart, type TrackingDay, type TrackingSession } from "@/lib/tracking";
import { isAbsExercise } from "@/lib/workout-plan";
import type { WorkoutDraft } from "@/lib/workout-draft";
import { createClient } from "@/utils/supabase/client";

const WorkoutLogger = dynamic(() => import("@/components/tracking-session"), {
  ssr: false, loading: () => <div className="track-card track-loading" role="status">Opening workout…</div>,
});

function weekLabel(start: string) {
  const end = shiftDate(start, 6);
  return start.slice(0, 7) === end.slice(0, 7) ? `${Number(start.slice(-2))}–${shortDate(end)}` : `${shortDate(start)} – ${shortDate(end)}`;
}

export function TrackingPage({ userId, initials, data, requestedDay }: { userId: string; initials: string; data: TrackingData; requestedDay?: string }) {
  const router = useRouter();
  const monday = weekStart(data.today);
  const dates = weekDays.map((_, index) => shiftDate(monday, index));
  const todayIndex = dates.indexOf(data.today);
  const [index, setIndex] = useState(data.days.find((day) => day.databaseId === requestedDay)?.index ?? todayIndex);
  const [sessions, setSessions] = useState(data.sessions);
  const [unit, setUnit] = useState(data.weightUnit);
  const [active, setActive] = useState<TrackingDay | null>(null);
  const [swaps, setSwaps] = useState<Record<string, string>>({});
  const [editedLoads, setEditedLoads] = useState<Record<string, number>>({});
  const [toast, setToast] = useState("");
  const [accountError, setAccountError] = useState("");
  const [applying, setApplying] = useState(false);
  const workspace = useRef<HTMLDivElement>(null);
  const upgrade = useRef<HTMLDialogElement>(null);
  const cachedSession = `repforge:open-session:${userId}`;
  const selected = data.days.find((day) => day.index === index);
  const activeFor = (id?: string) => sessions.find((session) => session.dayId === id && session.status === "active");
  const finishedThisWeek = (id: string) => sessions.some((item) => item.dayId === id && item.status === "completed" && item.date >= monday && item.date <= dates[6]);
  const completed = data.days.filter((day) => finishedThisWeek(day.databaseId)).length;
  const muscleDays = (muscle: string) => data.days.filter((day) => day.exercises.some((exercise) => exercise.muscleGroup === muscle)).length;
  const chosen = selected?.exercises.map((exercise) => swaps[`${selected.databaseId}:${exercise.id}`] ?? exercise.id) ?? [];
  const containsCore = selected?.exercises.some(isAbsExercise);
  const byId = new Map(data.catalog.map((exercise) => [exercise.id, exercise]));

  useEffect(() => {
    let restore = true;
    queueMicrotask(() => {
      if (!restore) return;
      try {
        const previousUnit = window.localStorage.getItem(`repforge:tracking-unit:${userId}`);
        if (previousUnit === "kg" || previousUnit === "lb") setUnit(previousUnit);
      } catch { /* The preference remains available for this visit. */ }
      try {
        const id = window.sessionStorage.getItem(cachedSession);
        const day = data.days.find((item) => item.databaseId === id);
        if (day && day.exercises.length && !requestedDay) {
          setIndex(day.index);
          setActive(day);
        }
      } catch { /* Session drafts still have their own recovery. */ }
    });
    return () => { restore = false; };
  }, [cachedSession, data.days, requestedDay, userId]);

  const focusWorkspace = () => requestAnimationFrame(() => {
    workspace.current?.focus({ preventScroll: true });
    if (workspace.current && workspace.current.getBoundingClientRect().top < 0) workspace.current.scrollIntoView({ block: "start" });
  });

  const start = () => {
    if (!selected?.exercises.length) return;
    setToast("");
    const exercises = selected.exercises.map((exercise, position) => {
      const substitute = byId.get(chosen[position]);
      return { ...exercise, ...substitute, lastWeight: editedLoads[chosen[position]] ?? substitute?.lastWeight ?? exercise.lastWeight };
    });
    setActive({ ...selected, exercises });
    try { window.sessionStorage.setItem(cachedSession, selected.databaseId); } catch { /* The draft still saves. */ }
    focusWorkspace();
  };

  const close = (draft: WorkoutDraft | null, status: TrackingSession["status"]) => {
    if (draft?.revision) {
      const next = { id: draft.sessionId, dayId: draft.workoutId, status, date: trackingDate(new Date(draft.finishedAt ?? draft.startedAt)) };
      setSessions((current) => [next, ...current.filter((session) => session.id !== next.id && (session.dayId !== next.dayId || session.status !== "active"))]);
    } else if (active && draft) {
      setSessions((current) => current.filter((session) => session.dayId !== active.databaseId || session.status !== "active"));
    }
    if (status === "completed" && draft) {
      const loads = Object.values(draft.sets).flat().filter((set) => set.completed).map((set) => [set.exerciseId, set.weight]);
      setEditedLoads((current) => ({ ...current, ...Object.fromEntries(loads) }));
      setToast("Workout saved.");
    }
    setActive(null);
    try { window.sessionStorage.removeItem(cachedSession); } catch { /* Closing the logger is still immediate. */ }
    focusWorkspace();
  };

  const applyBalancedPlan = async () => {
    if (applying) return;
    setAccountError("");
    setApplying(true);
    try {
      const { error } = await createClient().rpc("ensure_tracking_plan", { p_replace: true }).abortSignal(AbortSignal.timeout(12_000));
      if (error) throw error;
      upgrade.current?.close();
      setSwaps({});
      router.refresh();
    } catch {
      setAccountError("The balanced plan could not be applied. Try again.");
    } finally { setApplying(false); }
  };

  const logout = async () => {
    setAccountError("");
    const { error } = await createClient().auth.signOut();
    if (error) setAccountError("Sign-out failed. Try again.");
    else window.location.assign("/login");
  };

  return <div className="track-app">
    <header className="track-header"><div className="track-header-inner">
      <a href="#tracking" className="track-brand"><span><Dumbbell size={21} strokeWidth={2.4} /></span>RepForge</a>
      <nav aria-label="Tracking sections"><a href="#workouts"><CalendarDays size={16} /> Workouts</a><a href="#weight"><Scale size={16} /> Weight</a></nav>
      <details className="track-account"><summary aria-label="Account menu">{initials}<ChevronDown size={13} /></summary>
        <div><button type="button" onClick={() => void logout()}><LogOut size={15} /> Log out</button>{accountError && <p role="alert">{accountError}</p>}</div>
      </details>
    </div></header>
    <main id="tracking" className="track-main">
      <div className="track-page-head">
        <div><h1>Training tracker</h1><p>Plan your week, log your sets and track your weight.</p></div>
        <span className="track-date"><CalendarDays size={16} /> {shortDate(data.today, { weekday: "short", day: "numeric", month: "short" })}</span>
      </div>
      <div className="track-layout">
        <div id="workouts" className="track-workspace" tabIndex={-1} ref={workspace}>
          <p className="track-save-status" role="status">{toast && <><Check size={16} /> {toast}</>}</p>
          {active ? <WorkoutLogger key={active.databaseId} userId={userId} workout={active} unit={unit} autoRest={data.autoRest}
            activeSessionId={activeFor(active.databaseId)?.id ?? (data.activityAvailable ? null : undefined)}
            onClose={(draft) => close(draft, "active")} onFinish={(draft) => close(draft, "completed")} /> : <>
            <section className="track-hero" aria-labelledby="track-hero-heading">
              <p className="track-hero-label"><span /> {index === todayIndex ? "Today’s workout" : `${weekDays[index]} workout`}</p>
              <h2 id="track-hero-heading">{selected?.title ?? "Rest day"}</h2>
              <p className="track-hero-focus">{selected?.focus || (selected ? "" : "Take time to recover.")}</p>
              {selected && <>
                <div className="track-hero-meta"><span><Clock3 size={15} /> {selected.duration} min</span><span><Dumbbell size={16} /> {selected.exercises.length} {selected.exercises.length === 1 ? "exercise" : "exercises"}</span></div>
                <button className="track-button track-button-hero" type="button" disabled={!selected.exercises.length} onClick={start}>{activeFor(selected.databaseId) ? "Resume workout" : "Start workout"} <ArrowRight size={17} /></button>
              </>}
            </section>
            <section className="track-card track-plan" aria-labelledby="plan-heading">
              <div className="track-section-top"><div className="track-section-title"><span className="track-section-icon"><CalendarDays size={19} /></span><h2 id="plan-heading">Weekly workouts</h2></div><span className="track-week-range">{weekLabel(monday)}</span></div>
              <div className="track-week" role="group" aria-label="Choose workout day">
                {weekDays.map((day, dayIndex) => {
                  const workout = data.days.find((item) => item.index === dayIndex);
                  const done = workout && finishedThisWeek(workout.databaseId);
                  return <button key={day} type="button" aria-label={`${day}, ${workout?.title ?? "Rest day"}${done ? ", completed" : ""}`}
                    aria-pressed={index === dayIndex} aria-current={todayIndex === dayIndex ? "date" : undefined}
                    onClick={() => { setIndex(dayIndex); setToast(""); }}>
                    <span>{day.slice(0, 3)}</span><strong>{Number(dates[dayIndex].slice(-2))}</strong>
                    <span className="track-week-title">{workout?.title ?? "Rest"}</span>{done ? <Check size={13} /> : <i />}
                  </button>;
                })}
              </div>
              <div className="track-plan-progress"><span><Check size={14} /> {completed} of {data.days.length} workouts logged this week</span>{containsCore && <span><Flame size={14} /> Core each training day</span>}</div>
              {data.days.length > 0 && <p className="track-plan-focus">{["Biceps", "Chest"].map((muscle) => {
                const count = muscleDays(muscle);
                return <span key={muscle}><strong>{muscle}</strong> {count} {count === 1 ? "day" : "days"}</span>;
              })}</p>}
              {data.planError && <p className="track-error" role="alert">{data.planError}</p>}
              {selected && selected.exercises.length > 0 && <div className="track-movements">
                <div className="track-movements-heading"><h3>{selected.day} exercises</h3><span>Sets × reps</span></div>
                <ol>{selected.exercises.map((exercise, position) => {
                  const current = byId.get(chosen[position]);
                  const original = byId.get(exercise.id);
                  const used = new Set(chosen.filter((_, other) => other !== position));
                  const alternatives = exerciseAlternatives(original, data.catalog, used);
                  if (original && current?.id !== original.id && !used.has(original.id)) alternatives.unshift(original);
                  const core = isAbsExercise(exercise);
                  return <li key={exercise.id} className={core ? "track-core-exercise" : undefined}>
                    <span className="track-exercise-index">{core ? <Target size={16} /> : position + 1}</span>
                    <div className="track-movement-name"><strong>{current?.name ?? exercise.name}</strong><small>{core ? "Abs · " : ""}{current?.equipment ?? exercise.equipment}{(current?.repsPerSide ?? exercise.repsPerSide) ? " · Per side" : ""}</small></div>
                    <span className="track-prescription">{exercise.sets} × {exercise.repMin}–{exercise.repMax}</span>
                    {alternatives.length > 0 && !activeFor(selected.databaseId) ? <label className="track-swap" title={`Swap ${current?.name ?? exercise.name}`}><ArrowLeftRight size={16} />
                      <select aria-label={`Swap ${current?.name ?? exercise.name}`} value={chosen[position]} onChange={(event) => setSwaps((previous) => ({ ...previous, [`${selected.databaseId}:${exercise.id}`]: event.target.value }))}>
                        <option value={chosen[position]}>{current?.name ?? exercise.name}</option>
                        {alternatives.map((option) => <option key={option.id} value={option.id}>{option.name} · {option.equipment}</option>)}
                      </select></label> : <span className="track-swap-placeholder" />}
                  </li>;
                })}</ol>
              </div>}
              {data.customPlan && <button className="track-link track-plan-upgrade" type="button" onClick={() => { setAccountError(""); upgrade.current?.showModal(); }}>Use the balanced weekly plan <ArrowRight size={15} /></button>}
            </section>
          </>}
        </div>
        <TrackingWeight initial={data.weights} today={data.today} initialError={data.weightError} unit={unit} onUnit={(next) => {
          setUnit(next);
          try { window.localStorage.setItem(`repforge:tracking-unit:${userId}`, next); } catch { /* The selected unit still applies this visit. */ }
        }} />
      </div>
      <dialog ref={upgrade} className="track-dialog" aria-labelledby="upgrade-title" onCancel={(event) => { if (applying) event.preventDefault(); }}>
        <div className="track-dialog-title"><h2 id="upgrade-title">Use the balanced plan?</h2></div>
        <p>This replaces your weekly templates with two push, two pull and two leg days, with direct biceps work on three days and Sunday off. Logged workouts and weigh-ins stay in your history.</p>
        {accountError && <p role="alert" className="track-error">{accountError}</p>}
        <div className="track-dialog-actions"><button type="button" className="track-button track-button-outline" disabled={applying} onClick={() => upgrade.current?.close()}>Cancel</button><button type="button" className="track-button track-button-primary" disabled={applying} onClick={() => void applyBalancedPlan()}>{applying ? "Applying…" : "Use balanced plan"}</button></div>
      </dialog>
    </main>
  </div>;
}
