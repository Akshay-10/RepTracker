export default function Loading() {
  return <div className="route-loading" role="status" aria-label="Loading page">
    <span className="eyebrow">REPFORGE</span>
    <div className="loading-line" /><div className="loading-line short" />
    <div className="loading-card" /><div className="loading-card compact" />
    <span className="sr-only">Loading your training data…</span>
  </div>;
}
