import test from "node:test";
import assert from "node:assert/strict";
import { unitToKg, displayLoadInput } from "../lib/units.ts";
test("fractional kg and lbs survive normalized storage without losing decimal entries", () => {
  for (const unit of ["kg", "lb"]) for (const value of [0, 12.5, 27.5, 31.25, 50.75, 100.01]) {
    const stored = Number(unitToKg(value, unit).toFixed(5));
    assert.equal(displayLoadInput(stored, unit), String(value));
  }
});
