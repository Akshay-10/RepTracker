"use client";

import { ArrowRight, BrainCircuit, LoaderCircle, Sparkles } from "lucide-react";
import { useState } from "react";
import { motion } from "motion/react";
import type { CoachResponse } from "@/lib/types";
import { CoachTag } from "@/components/ui";

type LiveCoachContext = {
  profile: Record<string, unknown>;
  completedSessions: number;
  consistencyPercent: number;
  weeklyVolume: number;
  recentRecords: unknown[];
  currentWorkout: string | null;
};

export function CoachCard({
  initialRecommendation,
  liveContext,
}: {
  initialRecommendation: {
    summary: string;
    nextActions: string[];
    createdAt: string;
  } | null;
  liveContext: LiveCoachContext;
}) {
  const [response, setResponse] = useState<CoachResponse | null>(
    initialRecommendation
      ? {
          summary: initialRecommendation.summary,
          recommendations: [],
          warnings: [],
          next_actions: initialRecommendation.nextActions,
          confidence: "high",
          source: "cache",
        }
      : null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [question, setQuestion] = useState("");
  const sourceLabel =
    response?.source === "ai"
      ? "Live AI"
      : response?.source === "cache"
        ? "Cached AI"
        : response?.source === "local"
          ? "Local coach"
          : "Ready";

  const askCoach = async (taskType = "weekly_review") => {
    if (loading) return;
    setLoading(true);
    setError("");
    try {
      const result = await fetch("/api/ai/coach", {
        method: "POST",
        signal: AbortSignal.timeout(45000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          task_type: taskType,
          user_summary: liveContext.profile,
          training_summary: {
            completed_sessions: liveContext.completedSessions,
            consistency_percent: liveContext.consistencyPercent,
            weekly_volume: liveContext.weeklyVolume,
            recent_personal_records: liveContext.recentRecords,
          },
          current_workout: liveContext.currentWorkout,
          user_question: question || "Review my week and give me one priority.",
        }),
      });
      if (!result.ok) {
        const payload = (await result.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(payload?.error || "Coach unavailable");
      }
      setResponse(await result.json());
      setQuestion("");
    } catch (error) {
      setError(error instanceof Error && error.name === "TimeoutError"
        ? "The coach took too long to respond. Please try again."
        : "Could not get a review right now. Your workout is unaffected; please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="coach-card">
      <div className="coach-orb">
        <BrainCircuit size={24} />
      </div>
      <div className="coach-card-top">
        <CoachTag />
        <span className={`source-pill ${response?.source ?? "local"}`}>
          {sourceLabel}
        </span>
      </div>
      <h2>{response ? "Your training review" : "A clearer next step"}</h2>
      <p>{response?.summary ?? "Forge AI will analyze your saved profile, completed sessions, volume, records, and feedback only when you ask."}</p>
      {response && <div className="coach-insight">
        <Sparkles size={15} />
        <span>
          <strong>{response ? "Next move" : "Data boundary"}</strong>
          {response?.next_actions[0] ?? "Compact summaries only—never your full raw history."}
        </span>
      </div>}
      {error && <p className="coach-error" role="alert">{error}</p>}
      {!response && <button className="button button-secondary coach-review-button" disabled={loading} onClick={() => void askCoach()}>
        {loading ? "Reviewing your training…" : "Review my training"}
      </button>}
      <div className="coach-ask">
        <input
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && question.trim() && !loading && askCoach("progress_explanation")}
          placeholder="Ask about progress or a plateau…"
          aria-label="Ask Forge AI"
        />
        <motion.button
          whileTap={{ scale: 0.93 }}
          onClick={() => askCoach("progress_explanation")}
          disabled={loading || !question.trim()}
          aria-label="Ask coach"
        >
          {loading ? <LoaderCircle className="spin" size={18} /> : <ArrowRight size={18} />}
        </motion.button>
      </div>
    </section>
  );
}
