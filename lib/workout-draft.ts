import type { ExerciseVariant, LoggedSet, WorkoutDay } from "./types";

export type RestState = { endsAt: number | null; remaining: number; total: number };
export type WorkoutDraft = {
  version: 2;
  userId: string;
  workoutId: string;
  sessionId: string;
  startedAt: number;
  updatedAt: number;
  revision: number;
  syncedRevision: number;
  sets: Record<string, LoggedSet[]>;
  variants: Record<string, ExerciseVariant>;
  warmupDone: boolean;
  rest: RestState;
  finishedAt: number | null;
};

export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type WorkoutCloud = {
  recover: (local: WorkoutDraft | null) => Promise<WorkoutDraft | null>;
  save: (draft: WorkoutDraft) => Promise<void>;
  finish: (draft: WorkoutDraft) => Promise<void>;
};
export type DraftSnapshot = {
  draft: WorkoutDraft | null;
  ready: boolean;
  saving: boolean;
  finishing: boolean;
  localError: boolean;
  error: string;
  restored: boolean;
};

export function workoutStorageKey(userId: string, workoutId: string) {
  return `repforge:workout:v2:${userId}:${workoutId}`;
}

export function createWorkoutDraft(userId: string, workout: WorkoutDay, sessionId: string, now = Date.now()): WorkoutDraft {
  return {
    version: 2, userId, workoutId: workout.databaseId ?? workout.key, sessionId,
    startedAt: now, updatedAt: now, revision: 0, syncedRevision: 0,
    sets: Object.fromEntries(workout.exercises.map((exercise) => [exercise.id,
      Array.from({ length: exercise.sets }, (_, index) => ({
        exerciseId: exercise.id, setNumber: index + 1, weight: exercise.lastWeight,
        reps: exercise.repMin, completed: false,
      })),
    ])),
    variants: Object.fromEntries(workout.exercises.flatMap((exercise) =>
      exercise.selectedVariant ? [[exercise.id, exercise.selectedVariant]] : [])),
    warmupDone: false, rest: { endsAt: null, remaining: 0, total: 0 }, finishedAt: null,
  };
}

export function restSeconds(rest: RestState, now = Date.now()) {
  return rest.endsAt === null ? rest.remaining : Math.min(rest.total, Math.max(0, Math.ceil((rest.endsAt - now) / 1000)));
}

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

// A stale/corrupt draft must never replace a different account or workout.
export function parseWorkoutDraft(raw: string | null, initial: WorkoutDraft): WorkoutDraft | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as WorkoutDraft;
    if (value.version !== 2 || value.userId !== initial.userId || value.workoutId !== initial.workoutId ||
      !uuid.test(value.sessionId) || !finite(value.startedAt) || !finite(value.updatedAt) ||
      !Number.isInteger(value.revision) || value.revision < 0 || !Number.isInteger(value.syncedRevision) ||
      value.syncedRevision > value.revision || !value.sets || !value.rest ||
      !finite(value.rest.remaining) || !finite(value.rest.total) ||
      (value.rest.endsAt !== null && !finite(value.rest.endsAt)) ||
      (value.finishedAt !== null && !finite(value.finishedAt))) return null;
    const sets = { ...initial.sets };
    for (const [id, defaults] of Object.entries(sets)) {
      const saved = value.sets[id];
      if (!Array.isArray(saved)) continue;
      sets[id] = defaults.map((fallback) => {
        const set = saved.find((item) => item.setNumber === fallback.setNumber && item.exerciseId === id);
        return set && finite(set.weight) && set.weight >= 0 && set.weight <= 99999 &&
          Number.isInteger(set.reps) && set.reps >= 0 && set.reps <= 1000 && typeof set.completed === "boolean"
          ? { exerciseId: id, setNumber: set.setNumber, weight: set.weight, reps: set.reps, completed: set.completed }
          : fallback;
      });
    }
    const variants = Object.fromEntries(Object.entries(value.variants ?? {}).filter(([id, variant]) =>
      id in initial.sets && variant && typeof variant.name === "string" && typeof variant.equipment === "string"));
    return { ...value, sets, variants, warmupDone: value.warmupDone === true };
  } catch { return null; }
}

export class WorkoutDraftStore {
  private state: DraftSnapshot = { draft: null, ready: false, saving: false, finishing: false, localError: false, error: "", restored: false };
  private listeners = new Set<() => void>();
  private initialization: Promise<void> | null = null;
  private pending: Promise<void> | null = null;
  private scheduled: ReturnType<typeof setTimeout> | undefined;
  private storage: () => DraftStorage;
  private cloud: WorkoutCloud;
  private initial: () => WorkoutDraft;
  readonly key: string;

  constructor(options: { key: string; storage: () => DraftStorage; cloud: WorkoutCloud; initial: () => WorkoutDraft }) {
    this.key = options.key;
    this.storage = options.storage;
    this.cloud = options.cloud;
    this.initial = options.initial;
  }

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private publish(update: Partial<DraftSnapshot>) {
    this.state = { ...this.state, ...update };
    this.listeners.forEach((listener) => listener());
  }
  private backup(draft: WorkoutDraft) {
    try {
      this.storage().setItem(this.key, JSON.stringify(draft));
      this.publish({ localError: false });
    } catch { this.publish({ localError: true }); }
  }

  initialize = () => {
    if (this.initialization) return this.initialization;
    this.initialization = this.restore();
    return this.initialization;
  };
  private async restore() {
    const initial = this.initial();
    let local: WorkoutDraft | null = null;
    try {
      local = parseWorkoutDraft(this.storage().getItem(this.key), initial);
      // Previous releases keyed drafts by the owned workout-day UUID.
      if (!local && uuid.test(initial.workoutId)) {
        const legacyKey = `repforge-active-workout-${initial.workoutId}`;
        const legacy = this.storage().getItem(legacyKey);
        const legacyId = this.storage().getItem(`${legacyKey}-session`);
        if (legacy) local = parseWorkoutDraft(JSON.stringify({ ...initial,
          sessionId: legacyId && uuid.test(legacyId) ? legacyId : initial.sessionId,
          sets: JSON.parse(legacy), revision: 1,
        }), initial);
      }
    }
    catch { this.publish({ localError: true }); }
    let draft = local ?? initial;
    try {
      const remote = await this.cloud.recover(local);
      if (remote) {
        // Unsynced local edits win, except when this exact session is already finished.
        if (!local || (remote.sessionId === local.sessionId && remote.finishedAt) || local.revision === local.syncedRevision) draft = remote;
        else if (remote.sessionId === local.sessionId) draft = { ...draft, startedAt: remote.startedAt };
      }
    } catch {
      this.publish({ error: "Cloud unavailable. Changes will retry automatically when you reconnect." });
    }
    // Never write the empty defaults during restoration.
    if (local || draft.revision > 0 || draft.finishedAt) this.backup(draft);
    this.publish({ draft, ready: true, restored: Boolean(local || draft.revision > 0) });
    if (draft.revision > draft.syncedRevision && !draft.finishedAt) this.schedule();
  }

  update = (change: (draft: WorkoutDraft) => WorkoutDraft) => {
    const draft = this.state.draft;
    if (!this.state.ready || !draft || draft.finishedAt || this.state.finishing) return;
    const next = { ...change(draft), revision: draft.revision + 1, updatedAt: Date.now() };
    // Write within the input event, not a later React effect; immediate refresh is safe.
    this.backup(next);
    this.publish({ draft: next });
    this.schedule();
  };

  private schedule() {
    clearTimeout(this.scheduled);
    this.scheduled = setTimeout(() => { void this.sync().catch(() => {}); }, 500);
  }

  sync = (): Promise<void> => {
    clearTimeout(this.scheduled);
    if (this.pending) return this.pending;
    this.pending = this.drain().finally(() => { this.pending = null; });
    return this.pending;
  };
  private async drain() {
    try {
      while (this.state.draft && !this.state.draft.finishedAt && this.state.draft.revision > this.state.draft.syncedRevision) {
        const snapshot = this.state.draft;
        this.publish({ saving: true, error: "" });
        await this.cloud.save(snapshot);
        const latest = this.state.draft;
        const next = { ...latest, syncedRevision: snapshot.revision };
        this.backup(next);
        this.publish({ draft: next });
      }
    } catch {
      this.publish({ error: "Cloud save pending. Check your connection and retry." });
      throw new Error("Your workout is not fully synced yet. Please retry before finishing.");
    } finally { this.publish({ saving: false }); }
  }

  finish = async () => {
    if (this.state.finishing || !this.state.draft || this.state.draft.finishedAt) return;
    if (!Object.values(this.state.draft.sets).flat().some((set) => set.completed)) return;
    this.publish({ finishing: true, error: "" });
    try {
      await this.sync();
      const draft = this.state.draft!;
      await this.cloud.finish(draft);
      const finished = { ...draft, finishedAt: Date.now(), rest: { endsAt: null, remaining: 0, total: 0 } };
      this.backup(finished);
      this.publish({ draft: finished });
    } catch (error) {
      this.publish({ error: error instanceof Error ? error.message : "Could not finish. Your draft is still available." });
      throw error;
    } finally { this.publish({ finishing: false }); }
  };

  startAnother = () => {
    if (!this.state.draft?.finishedAt) return;
    const draft = this.initial();
    this.backup(draft);
    this.publish({ draft, restored: false, error: "" });
  };
}
