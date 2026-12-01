"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { WorkoutDay } from "@/lib/types";
import type { WeightUnit } from "@/lib/units";
import { createWorkoutCloud } from "@/lib/workout-cloud";
import { createWorkoutDraft, workoutStorageKey, WorkoutDraftStore, type DraftSnapshot } from "@/lib/workout-draft";

// Reuse the queue across in-app navigation, including a save already in flight.
const stores = new Map<string, WorkoutDraftStore>();
const serverSnapshot: DraftSnapshot = { draft: null, ready: false, saving: false, finishing: false, localError: false, error: "", restored: false };
const getServerSnapshot = () => serverSnapshot;

export function useWorkoutDraft(userId: string, workout: WorkoutDay, unit: WeightUnit, activeSessionId?: string | null) {
  const [store] = useState(() => {
    const key = workoutStorageKey(userId, workout.databaseId ?? workout.key);
    const previous = typeof window !== "undefined" ? stores.get(key) : undefined;
    const previousDraft = previous?.getSnapshot().draft;
    if (previous && (!previousDraft || (!previousDraft.finishedAt && previousDraft.revision > 0))) return previous;
    const next = new WorkoutDraftStore({ key, storage: () => window.localStorage,
      initial: () => createWorkoutDraft(userId, workout, crypto.randomUUID(), Date.now(), unit),
      cloud: createWorkoutCloud(userId, workout, activeSessionId) });
    if (typeof window !== "undefined") stores.set(key, next);
    return next;
  });
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, getServerSnapshot);
  useEffect(() => {
    // An active session keeps its snapshot; a future fresh session uses the newest edited plan.
    store.setInitial(() => createWorkoutDraft(userId, workout, crypto.randomUUID(), Date.now(), unit));
  }, [store, userId, workout, unit]);
  useEffect(() => {
    void store.initialize();
    const retry = () => { if (navigator.onLine) void store.sync().catch(() => {}); };
    const visible = () => { if (document.visibilityState === "visible") retry(); };
    const guard = (event: BeforeUnloadEvent) => {
      const state = store.getSnapshot();
      if (state.localError && state.draft && state.draft.revision > state.draft.syncedRevision) event.preventDefault();
    };
    window.addEventListener("online", retry);
    window.addEventListener("beforeunload", guard);
    document.addEventListener("visibilitychange", visible);
    const interval = window.setInterval(retry, 15000);
    return () => {
      clearInterval(interval);
      window.removeEventListener("online", retry);
      window.removeEventListener("beforeunload", guard);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [store]);
  return { ...snapshot, store };
}
