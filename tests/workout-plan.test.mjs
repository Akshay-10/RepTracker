import test from "node:test";
import assert from "node:assert/strict";
import { validatePlanDay } from "../lib/workout-plan.ts";
const catalog = [ ...Array.from({ length: 6 }, (_, i) => ({ id: `main${i}`, target: "Chest", muscleGroup: "Chest" })), { id: "abs", target: "Abs", muscleGroup: "Core" } ];
const row = (exerciseId) => ({ exerciseId, sets: 3, repMin: 8, repMax: 12, rest: 60 });
const plan = { title: "Custom push day", dayOfWeek: 1, duration: 60, exercises: [row("main0"), row("abs")] };
test("a daily plan accepts five main movements plus one abs exercise", () => {
  assert.equal(validatePlanDay({ ...plan, exercises: [...catalog.slice(0, 5).map((item) => row(item.id)), row("abs")] }, catalog), null);
});
test("plans reject too many exercises, missing abs, duplicates, and invalid prescriptions", () => {
  for (const exercises of [catalog.map((item) => row(item.id)), [row("main0"), row("main1")], [row("main0"), row("main0"), row("abs")], [{ ...row("main0"), repMax: 2 }, row("abs")], [{ ...row("main0"), sets: 0 }, row("abs")]]) {
    assert.ok(validatePlanDay({ ...plan, exercises }, catalog));
  }
});
