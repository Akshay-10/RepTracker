"use client";

import { ArrowRight, CalendarDays, Clock3, Dumbbell, Flame, TrendingUp } from "lucide-react";
import Link from "next/link";
import { motion } from "motion/react";
import type { LiveSnapshot } from "@/lib/live-data";
import { Panel, PanelHeader, StreakBadge } from "@/components/ui";
import { ResumeWorkout } from "@/components/resume-workout";
import { CoachCard } from "@/components/coach-card";
import { displayVolume } from "@/lib/units";

const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function greeting() {
  const hour = Number(new Intl.DateTimeFormat("en-US", {
    hour: "numeric", hour12: false, timeZone: "Asia/Kolkata",
  }).format(new Date()));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

function nextScheduledWorkout(data: LiveSnapshot) {
  const today = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "Asia/Kolkata" }).format(new Date());
  const todayIndex = dayNames.indexOf(today);
  return data.plan
    .map((item) => ({ item, distance: (dayNames.indexOf(item.day) - todayIndex + 7) % 7 || 7 }))
    .sort((a, b) => a.distance - b.distance)[0]?.item;
}

export function DashboardContent({ data }: { data: LiveSnapshot }) {
  const today = data.todayWorkout;
  const nextWorkout = nextScheduledWorkout(data);
  const totalSets = today?.exercises.reduce((sum, item) => sum + item.sets, 0) ?? 0;
  const unit = data.preferences.units;

  return (
    <>
      <div className="dashboard-welcome">
        <div>
          <div className="welcome-inline">
            <p className="eyebrow">{greeting().toUpperCase()}, {data.profile.name.toUpperCase()}</p>
            <StreakBadge days={data.streak} />
          </div>
          <h1>{today ? <>Ready for <em>{today.title}?</em></> : <>Recovery is part of <em>the plan.</em></>}</h1>
          <p className="page-copy">
            {today ? "Your next set is the only thing that needs your attention right now." : "Your next scheduled workout will appear here when it is time to train."}
          </p>
        </div>
      </div>

      <ResumeWorkout userId={data.userId} plan={data.plan} active={data.activeWorkout} />

      {(data.setupRequired || data.plan.length === 0) && (
        <Panel className="setup-panel">
          <PanelHeader
            eyebrow="ONE-TIME SETUP"
            title="Create your training plan"
            action={<Link className="button button-primary" href="/onboarding">Finish setup <ArrowRight size={16} /></Link>}
          />
          <p>{data.setupRequired ? "Your plan is temporarily unavailable. Try again after the database setup is complete." : "Set your goal, schedule, and equipment to create your first live plan."}</p>
        </Panel>
      )}

      <div className="dashboard-primary">
        <motion.section
          className="today-card"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
        >
          <div className="today-card-noise" />
          <div className="today-card-lines" />
          <div className="today-card-content">
            <div className="today-card-top">
              <span className="status-chip"><span /> TODAY’S WORKOUT</span>
              <span className="week-chip">{today ? `${today.duration} MIN · ${totalSets} SETS` : "REST DAY"}</span>
            </div>
            <div className="today-card-main">
              <div>
                <p className="eyebrow">{today ? `${today.day.toUpperCase()} · TODAY` : "NO SESSION SCHEDULED"}</p>
                <h2>{today?.title ?? "Recovery day"}</h2>
                <p>{today?.focus ?? "Walk, recover, and return ready for your next session."}</p>
              </div>
            </div>
            {today && (
              <div className="workout-meta">
                <span><Clock3 size={15} /> {today.duration} min</span>
                <span><Dumbbell size={15} /> {today.exercises.length} exercises</span>
                <span><TrendingUp size={15} /> {totalSets} working sets</span>
              </div>
            )}
            <div className="today-footer">
              <Link className="button button-primary button-lg" href={today ? "/workout/today" : "/plan"}>
                {today ? "Start workout" : "View plan"} <ArrowRight size={18} />
              </Link>
              <div className="last-session">
                <span>LAST SESSION</span>
                <strong>{data.recentSession ? `${displayVolume(data.recentSession.volume, unit)} volume` : "No completed sessions"}</strong>
              </div>
            </div>
          </div>
        </motion.section>

        <Panel className="dashboard-summary">
          <PanelHeader eyebrow="LIVE SNAPSHOT" title="Your recent signal" action={<Link className="text-link" href="/progress">View progress <ArrowRight size={14} /></Link>} />
          <div className="dashboard-summary-list">
            <div><span><Flame size={16} /> Current streak</span><strong>{data.streak}<small> sessions</small></strong></div>
            <div><span><Dumbbell size={16} /> Last 28 days</span><strong>{data.completedLast28Days}<small> / {data.expectedLast28Days} sessions</small></strong></div>
            <div><span><TrendingUp size={16} /> This week</span><strong>{displayVolume(data.weeklyVolume, unit)}</strong></div>
          </div>
          {data.recentSession ? (
            <div className="dashboard-last-session">
              <p className="eyebrow">MOST RECENT SESSION</p>
              <strong>{displayVolume(data.recentSession.volume, unit)} volume</strong>
              <span>{data.recentSession.duration} min · completed {new Date(data.recentSession.completedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>
            </div>
          ) : (
            <div className="dashboard-last-session empty">
              <p className="eyebrow">YOUR FIRST SIGNAL</p>
              <strong>Complete your first workout</strong>
              <span>Your volume and consistency will appear here automatically.</span>
            </div>
          )}
        </Panel>
      </div>

      <div className="dashboard-secondary">
        <CoachCard
          initialRecommendation={data.aiRecommendation}
          liveContext={{
            profile: data.profile,
            completedSessions: data.completedLast28Days,
            consistencyPercent: data.consistencyPercent,
            weeklyVolume: data.weeklyVolume,
            recentRecords: data.recentRecords.slice(0, 5),
            currentWorkout: today?.title ?? null,
          }}
        />
        <Panel className="next-panel">
          <div className="next-icon"><CalendarDays size={21} /></div>
          <div>
            <p className="eyebrow">UP NEXT</p>
            <h3>{nextWorkout?.title ?? "Build your plan"}</h3>
            <p>{nextWorkout?.focus ?? "Set your schedule to see your next session."}</p>
          </div>
          <Link className="icon-button" href="/plan" aria-label="View workout plan"><ArrowRight size={18} /></Link>
        </Panel>
      </div>
    </>
  );
}
