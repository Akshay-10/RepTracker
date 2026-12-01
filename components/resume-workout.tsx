"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useCallback, useSyncExternalStore } from "react";
import type { WorkoutDay } from "@/lib/types";
import type { LiveSnapshot } from "@/lib/live-data";
import { workoutStorageKey, type WorkoutDraft } from "@/lib/workout-draft";

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener("focus", listener);
  window.addEventListener("repforge:workout-change", listener);
  return () => { window.removeEventListener("storage", listener); window.removeEventListener("focus", listener); window.removeEventListener("repforge:workout-change", listener); };
}

export function ResumeWorkout({ userId, plan, active }: { userId: string; plan: WorkoutDay[]; active: LiveSnapshot["activeWorkout"] }) {
  const read = useCallback(() => {
    try { return JSON.stringify(plan.map((day) => localStorage.getItem(workoutStorageKey(userId, day.databaseId ?? day.key)))); }
    catch { return "[]"; }
  }, [userId, plan]);
  const raw = useSyncExternalStore(subscribe, read, () => "[]");
  const drafts = (JSON.parse(raw) as Array<string | null>).flatMap((item) => {
    try {
      const draft = item ? JSON.parse(item) as WorkoutDraft : null;
      return draft?.version === 2 && draft.userId === userId && !draft.finishedAt && draft.revision > 0 && draft.sets ? [draft] : [];
    } catch { return []; }
  }).sort((a, b) => b.updatedAt - a.updatedAt);
  const draft = drafts[0];
  const workoutId = draft?.workoutId ?? active?.workoutId;
  const workout = plan.find((day) => day.databaseId === workoutId);
  if (!workout) return null;
  const count = draft ? Object.values(draft.sets).flat().filter((set) => set.completed).length : active?.completedSets ?? 0;
  return <section className="resume-workout-card" aria-label="Workout in progress">
    <div><strong>Continue {workout.title}</strong><p>{count} sets completed · your session is in progress</p></div>
    <Link href={`/workout/session/${workoutId}`} className="button button-primary">Resume workout <ArrowRight size={17} /></Link>
  </section>;
}
