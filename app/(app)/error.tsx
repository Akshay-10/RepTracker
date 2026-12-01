"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <section className="workout-loading"><h1>Let’s try that again</h1><p>Your training data could not be loaded. Your saved workouts are still safe.</p><button className="button button-primary" onClick={reset}>Try again</button></section>;
}
