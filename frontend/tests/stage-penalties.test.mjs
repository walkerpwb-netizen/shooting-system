import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../app/judge/[competitionId]/[disciplineId]/page.tsx", import.meta.url), "utf8");
const code = source.slice(source.indexOf("function numericPenalty("), source.indexOf("function buildTestStageScorePayload("));
const compiled = ts.transpileModule(`${code}\nmodule.exports = { sanitizeStageScoreInput, dynamicStagePreview };`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
const context = { module: { exports: {} } };
vm.runInNewContext(compiled, context);
const { sanitizeStageScoreInput, dynamicStagePreview } = context.module.exports;

const stage = {
  paper_required_hits: 0, paper_no_shoots: 0, steel_no_shoots: 0,
  poppers: 7, mini_poppers: 0, plates: 0, mini_plates: 0, steel_targets: 7,
  popper_points: 10, penalty_miss: "0", penalty_no_shoot: "0", penalty_procedural: "-20",
  penalty_ftsa: "0", penalty_extra_shot: "-30", penalty_extra_hit: "0",
  custom_penalties: [{ name: "Kara", value: "-5" }],
};
const input = {
  time_seconds: "10", power_factor: "minor", hits_a: 0, hits_c: 0, hits_d: 0, paper_misses: 0,
  steel_hits: 0, steel_misses: 0, popper_hits: 7, popper_misses: 0, mini_popper_hits: 0,
  mini_popper_misses: 0, plate_hits: 0, plate_misses: 0, mini_plate_hits: 0, mini_plate_misses: 0,
  no_shoots: 0, procedurals: 1, ftsa: 3, extra_shots: 1, extra_hits: 2,
  custom_penalties: [{ name: "Kara", value: "-5", count: 1 }],
};

test("preview includes enabled penalties and clears disabled counters", () => {
  const sanitized = sanitizeStageScoreInput(stage, input);
  assert.equal(sanitized.procedurals, 1);
  assert.equal(sanitized.extra_shots, 1);
  assert.equal(sanitized.ftsa, 0);
  assert.equal(sanitized.extra_hits, 0);
  const preview = dynamicStagePreview(stage, input);
  assert.equal(preview.positivePoints, 70);
  assert.equal(preview.penaltyPoints, -55);
  assert.equal(preview.finalPoints, 15);
  assert.equal(preview.hitFactor, 1.5);
});

test("disabled custom and standard penalties do not affect the preview", () => {
  const disabled = { ...stage, penalty_procedural: "0", penalty_extra_shot: "0", custom_penalties: [{ name: "Kara", value: "0" }] };
  const sanitized = sanitizeStageScoreInput(disabled, input);
  assert.equal(sanitized.custom_penalties.length, 0);
  assert.equal(dynamicStagePreview(disabled, input).finalPoints, 70);
});
