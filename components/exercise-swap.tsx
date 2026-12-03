import { ArrowLeftRight } from "lucide-react";
import type { ExerciseOption } from "@/lib/tracking";

export function ExerciseSwap({ name, value, options, onChange, showText = false }: {
  name: string;
  value: string;
  options: ExerciseOption[];
  onChange: (exerciseId: string) => void;
  showText?: boolean;
}) {
  const label = `Swap ${name}`;
  return <label className="track-swap" title={label}>
    <ArrowLeftRight size={16} aria-hidden="true" />
    {showText && <span>Swap</span>}
    <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value={value}>{name}</option>
      {options.map((option) => <option key={option.id} value={option.id}>{option.name} · {option.equipment}</option>)}
    </select>
  </label>;
}
