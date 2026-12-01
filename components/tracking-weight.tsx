"use client";

import { ArrowDownRight, ArrowUpRight, Pencil, Plus, Scale, X } from "lucide-react";
import { useRef, useState } from "react";
import { shortDate, toWeighIn, trackingDate, type WeighIn, type WeightRow } from "@/lib/tracking";
import { kgToUnit, unitToKg, type WeightUnit } from "@/lib/units";
import { createClient } from "@/utils/supabase/client";

function weightText(kg: number, unit: WeightUnit) {
  return kgToUnit(kg, unit).toLocaleString("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}

function WeightTrend({ entries, unit }: { entries: WeighIn[]; unit: WeightUnit }) {
  if (entries.length < 2) return (
    <div className="track-chart-empty">
      <Scale size={19} aria-hidden="true" />
      <span>{entries.length ? "Log one more weigh-in to see your trend." : "Your trend will appear after two weigh-ins."}</span>
    </div>
  );

  const points = entries.slice(0, 30).reverse();
  const first = points[0];
  const last = points[points.length - 1];
  const time = (date: string) => Date.parse(`${date}T00:00:00Z`);
  const values = points.map((entry) => entry.kg);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const padding = Math.max((max - min) * 0.15, 0.1);
  const nodes = points.map((entry) => [
    6 + 308 * ((time(entry.date) - time(first.date)) / (time(last.date) - time(first.date))),
    10 + 84 * ((max + padding - entry.kg) / (max - min + padding * 2)),
  ]);
  const line = nodes.map((node) => node.join(",")).join(" ");
  return (
    <figure className="track-chart">
      <svg viewBox="0 0 320 105" role="img" aria-label={`Weight trend from ${weightText(first.kg, unit)} to ${weightText(last.kg, unit)} ${unit}`}>
        <defs><linearGradient id="tracking-weight-fill" x2="0" y2="1"><stop stopColor="#e97a55" stopOpacity=".28"/><stop offset="1" stopColor="#e97a55" stopOpacity="0"/></linearGradient></defs>
        {[19, 46, 73, 100].map((y) => <line key={y} x1="0" x2="320" y1={y} y2={y} className="track-chart-grid" />)}
        <polygon points={`6,104 ${line} 314,104`} fill="url(#tracking-weight-fill)" />
        <polyline points={line} className="track-chart-line" />
        <circle cx={nodes.at(-1)?.[0]} cy={nodes.at(-1)?.[1]} r="4" className="track-chart-dot" />
      </svg>
      <figcaption><span>{shortDate(first.date)}</span><span>{shortDate(last.date)}</span></figcaption>
    </figure>
  );
}

export function TrackingWeight({ initial, today, initialError, unit, onUnit }: {
  initial: WeighIn[]; today: string; initialError: string; unit: WeightUnit; onUnit: (unit: WeightUnit) => void;
}) {
  const [entries, setEntries] = useState(initial);
  const [showAll, setShowAll] = useState(false);
  const [date, setDate] = useState(today);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const modal = useRef<HTMLDialogElement>(null);
  const latest = entries[0];
  const previous = entries[1];
  const delta = latest && previous ? latest.kg - previous.kg : null;
  const maxDate = trackingDate();
  const existingForDate = entries.find((entry) => entry.date === date);

  const selectDate = (nextDate: string) => {
    setDate(nextDate);
    const existing = entries.find((entry) => entry.date === nextDate);
    setValue(existing ? String(Number(kgToUnit(existing.kg, unit).toFixed(2))) : "");
    setError("");
  };

  const open = (entryDate: string) => {
    setMessage("");
    selectDate(entryDate);
    modal.current?.showModal();
  };

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const kg = Number(unitToKg(Number(value), unit).toFixed(5));
    if (!value.trim() || !Number.isFinite(kg) || kg < 0.01 || kg > 999.99 || !date || date > maxDate) {
      setError("Choose a valid date and enter a positive weight.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const result = await createClient().rpc("log_body_weight", { p_date: date, p_weight_kg: kg })
        .abortSignal(AbortSignal.timeout(12_000)).single<WeightRow>();
      if (result.error || !result.data) throw result.error ?? new Error();
      const saved = toWeighIn(result.data);
      setEntries((current) => [saved, ...current.filter((entry) => entry.date !== saved.date)].sort((a, b) => b.date.localeCompare(a.date)));
      setMessage(existingForDate ? "Weigh-in updated." : "Weigh-in saved.");
      modal.current?.close();
    } catch {
      setError("Your weight couldn’t be saved. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="track-card track-weights" id="weight" aria-labelledby="weight-heading">
      <div className="track-section-top">
        <div className="track-section-title"><span className="track-section-icon"><Scale size={19} /></span><h2 id="weight-heading">Weight tracker</h2></div>
        <div className="track-unit" aria-label="Weight unit" role="group">
          {(["kg", "lb"] as const).map((option) => <button key={option} type="button" aria-pressed={unit === option} onClick={() => onUnit(option)}>{option}</button>)}
        </div>
      </div>
      <div className="track-weight-current">
        <span>Latest weigh-in</span>
        <div><strong>{latest ? weightText(latest.kg, unit) : "—"}</strong> <span>{unit}</span></div>
        <p>{delta === null ? (latest ? shortDate(latest.date) : "No weight logged yet") : <>
          <span className="track-delta">{delta > 0 ? <ArrowUpRight size={13} /> : delta < 0 ? <ArrowDownRight size={13} /> : null}{delta > 0 ? "+" : ""}{weightText(delta, unit)} {unit}</span>
          <span>since {shortDate(previous.date)}</span>
        </>}</p>
      </div>
      <WeightTrend entries={entries} unit={unit} />
      <button type="button" className="track-button track-button-outline track-weight-action" onClick={() => open(trackingDate())}><Plus size={17} /> Log weight</button>
      <p role="status" className="track-weight-status">{message}</p>
      {initialError && entries.length === 0 && <p role="alert" className="track-error">{initialError}</p>}
      {entries.length > 0 && <div className="track-history">
        <div className="track-history-head"><h3>Recent weigh-ins</h3>{entries.length > 3 && <button type="button" className="track-link" onClick={() => setShowAll(!showAll)}>{showAll ? "Show less" : "Show all"}</button>}</div>
        <ul>{(showAll ? entries : entries.slice(0, 3)).map((entry) => (
          <li key={entry.id}><time dateTime={entry.date}>{shortDate(entry.date, { day: "numeric", month: "short", year: "numeric" })}</time><strong>{weightText(entry.kg, unit)} {unit}</strong><button className="track-icon-button" type="button" aria-label={`Edit weight for ${shortDate(entry.date)}`} onClick={() => open(entry.date)}><Pencil size={14} /></button></li>
        ))}</ul>
      </div>}
      <dialog className="track-dialog" ref={modal} aria-labelledby="weight-dialog-title" onCancel={(event) => { if (saving) event.preventDefault(); }}>
        <form onSubmit={save}>
          <div className="track-dialog-title"><h2 id="weight-dialog-title">{existingForDate ? "Edit weigh-in" : "Log weight"}</h2><button className="track-icon-button" type="button" aria-label="Close" disabled={saving} onClick={() => modal.current?.close()}><X size={19} /></button></div>
          <label>Date<input type="date" value={date} max={maxDate} required disabled={saving} onChange={(event) => selectDate(event.target.value)} /></label>
          <label>Body weight ({unit})<input type="number" inputMode="decimal" step="0.01" min="0.01" value={value} placeholder={unit === "kg" ? "70.00" : "154.00"} required disabled={saving} onChange={(event) => setValue(event.target.value)} /></label>
          {error && <p className="track-error" role="alert">{error}</p>}
          <button type="submit" className="track-button track-button-primary" disabled={saving}>{saving ? "Saving…" : "Save weight"}</button>
        </form>
      </dialog>
    </section>
  );
}
