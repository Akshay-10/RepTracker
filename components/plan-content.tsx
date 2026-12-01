"use client";

import {
  ArrowRight,
  Check,
  Clock3,
  Dumbbell,
  Pencil,
  LockKeyhole,
  Settings2,
  Shuffle,
} from "lucide-react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { WorkoutDay, WorkoutExercise } from "@/lib/types";
import { PlanEditor } from "@/components/plan-editor";
import { isAbsExercise } from "@/lib/workout-plan";
import { CoachTag, PageHeading, Panel, PanelHeader } from "@/components/ui";
import { createClient } from "@/utils/supabase/client";

export function PlanContent({
  plan,
  initialVariationMode,
  catalog,
  initialDay,
  initialEdit,
}: {
  plan: WorkoutDay[];
  initialVariationMode: "stable" | "moderate" | "high";
  catalog: WorkoutExercise[];
  initialDay?: string;
  initialEdit?: boolean;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState(initialDay ?? plan[0]?.databaseId ?? plan[0]?.key ?? "");
  const [editing, setEditing] = useState(initialEdit ?? false);
  const [saved, setSaved] = useState(false);
  const [mode, setMode] = useState<"stable" | "moderate" | "high">(
    initialVariationMode,
  );
  const [modeStatus, setModeStatus] = useState("");
  const saveMode = async (nextMode: "stable" | "moderate" | "high") => {
    setMode(nextMode);
    setModeStatus("Saving…");
    const supabase = createClient();
    const { data } = await supabase.auth.getClaims();
    const userId = data?.claims?.sub;
    if (!userId) {
      setModeStatus("Sign in again to save");
      return;
    }
    const { error } = await supabase
      .from("user_preferences")
      .update({ variation_mode: nextMode, updated_at: new Date().toISOString() })
      .eq("user_id", userId);
    setModeStatus(error ? error.message : "Saved");
  };
  const day = plan.find((item) => (item.databaseId ?? item.key) === selected) ?? plan[0];
  if (!day) {
    return (
      <>
        <PageHeading
          eyebrow="YOUR PROGRAM"
          title="No active plan yet."
          copy="Set your goals and schedule to create your training plan."
          actions={<Link className="button button-primary" href="/onboarding">Create a plan <ArrowRight size={17} /></Link>}
        />
        <Panel className="rest-day-card">
          <span>0</span>
          <h3>Your plan will appear here.</h3>
          <p>Choose how often you want to train and the equipment available to you.</p>
        </Panel>
      </>
    );
  }
  const totalSets = day.exercises.reduce((sum, item) => sum + item.sets, 0);

  return (
    <>
      <PageHeading
        eyebrow="YOUR PROGRAM"
        title="Your training plan"
        copy={`${plan.length} training days · up to 5 exercises + 1 abs finisher each day.`}
        actions={
          <Link className="button button-primary" href={`/workout/session/${day.databaseId}`}>
            Start {day.day} workout <ArrowRight size={17} />
          </Link>
        }
      />
      {saved && <p className="plan-saved-note" role="status"><Check size={16} /> Workout updated. New sessions will use your changes.</p>}

      <div className="block-banner">
        <div className="block-number">{String(plan.length).padStart(2, "0")}</div>
        <div>
          <span className="status-chip"><span /> ACTIVE BLOCK</span>
          <h2>Active training plan</h2>
          <p>{plan.length} scheduled days · {plan.reduce((sum, item) => sum + item.exercises.reduce((sets, exercise) => sets + exercise.sets, 0), 0)} sets per week</p>
        </div>
      </div>

      <div className="plan-layout">
        <div className="plan-main">
          <div className="day-tabs" role="tablist" aria-label="Workout days">
            {plan.map((item) => (
              <button
                className={(item.databaseId ?? item.key) === selected ? "active" : ""}
                onClick={() => setSelected(item.databaseId ?? item.key)}
                role="tab"
                aria-selected={(item.databaseId ?? item.key) === selected}
                key={item.key}
              >
                <span>{item.shortDay}</span>
                <strong>{item.day.slice(0, 3)}</strong>
                <small>{item.exercises.length || "—"}</small>
              </button>
            ))}
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              className="day-program"
              key={day.key}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <div className="day-program-head">
                <div>
                  <p className="eyebrow">{day.day.toUpperCase()} · DAY {String(plan.indexOf(day) + 1).padStart(2, "0")}</p>
                  <h2>{day.title}</h2>
                  <p>{day.focus}</p>
                </div>
                {day.exercises.length > 0 && (
                  <div className="day-program-meta">
                    <span><Clock3 size={15} /> {day.duration} min</span>
                    <span><Dumbbell size={15} /> {totalSets} sets</span>
                    <button className="button button-secondary" onClick={() => { setSaved(false); setEditing(true); }}><Pencil size={15} /> Edit workout</button>
                  </div>
                )}
              </div>

              {day.exercises.length === 0 ? (
                <div className="rest-day-card">
                  <span>R</span>
                  <h3>Earned recovery.</h3>
                  <p>Walk, hydrate, eat well, and prepare for Monday. Adaptation is training too.</p>
                </div>
              ) : (
                <div className="program-exercises">
                  {day.exercises.map((item, index) => (
                    <div className="program-row" key={item.id}>
                      <span className="program-index">{String(index + 1).padStart(2, "0")}</span>
                      <span className="program-exercise">
                        <span>
                          {isAbsExercise(item) ? <em className="rotated-label">DAILY ABS</em> : item.kind === "main" ? (
                            <em className="anchor-label"><LockKeyhole size={10} /> ANCHOR</em>
                          ) : (
                            <em className="rotated-label"><Shuffle size={10} /> FLEX SLOT</em>
                          )}
                        </span>
                        <strong>{item.name}</strong>
                        <small>{item.target} · {item.focus}</small>
                      </span>
                      <span className="program-dose">
                        <strong>{item.sets} × {item.repMin}–{item.repMax}</strong>
                        <small>{item.rest}s rest</small>
                      </span>
                      <span className="program-equipment">{item.equipment}</span>
                      <Link href={`/exercises/${item.id}`} aria-label={`Open ${item.name}`}>
                        <ArrowRight size={17} />
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        <aside className="plan-aside">
          <Panel className="variation-settings-card">
            <PanelHeader
              eyebrow="VARIATION ENGINE"
              title="Exercise variety"
              action={<CoachTag>YOUR PREFERENCE</CoachTag>}
            />
            <p>
              Main lifts stay stable. Accessories rotate only when they match the
              same target, angle, and equipment.
            </p>
            <div className="mode-selector">
              {(["stable", "moderate", "high"] as const).map((item) => (
                <button
                  className={mode === item ? "active" : ""}
                  onClick={() => void saveMode(item)}
                  key={item}
                >
                  <span className="mode-radio">{mode === item && <Check size={11} />}</span>
                  <span>
                    <strong>{item[0].toUpperCase() + item.slice(1)}</strong>
                    <small>
                      {item === "stable"
                        ? "Fewest changes"
                        : item === "moderate"
                          ? "Balanced variety"
                          : "More frequent swaps"}
                    </small>
                  </span>
                  {item === "moderate" && <em>DEFAULT</em>}
                </button>
              ))}
            </div>
            {modeStatus && <p className="setting-save-status" role="status">{modeStatus}</p>}
            <Link className="button button-secondary full-button" href="/settings#variations">
              <Settings2 size={16} /> Tune variation settings
            </Link>
          </Panel>

        </aside>
      </div>
      {editing && <PlanEditor key={day.databaseId} day={day} catalog={catalog} occupiedDays={plan.filter((item) => item.databaseId !== day.databaseId).map((item) => item.day)}
        onClose={() => setEditing(false)} onSaved={() => { setEditing(false); setSaved(true); router.refresh(); }} />}
    </>
  );
}
