"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { WorkoutDay } from "@/lib/types";
import { createWorkoutCloud } from "@/lib/workout-cloud";
import { createWorkoutDraft, workoutStorageKey, WorkoutDraftStore, type DraftSnapshot } from "@/lib/workout-draft";

// Reuse the queue across in-app navigation, including a save already in flight.
const stores = new Map<string, WorkoutDraftStore>();
const serverSnapshot: DraftSnapshot = { draft: null, ready: false, saving: false, finishing: false, localError: false, error: "", restored: false };
const getServerSnapshot = () => serverSnapshot;

export function useWorkoutDraft(userId: string, workout: WorkoutDay) {
  const [store] = useState(() => {
    const key = workoutStorageKey(userId, workout.databaseId ?? workout.key);
    if (typeof window !== "undefined" && stores.has(key)) return stores.get(key)!;
    const next = new WorkoutDraftStore({ key, storage: () => window.localStorage,
      initial: () => createWorkoutDraft(userId, workout, crypto.randomUUID()),
      cloud: createWorkoutCloud(userId, workout) });
    if (typeof window !== "undefined") stores.set(key, next);
    return next;
  });
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, getServerSnapshot);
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
