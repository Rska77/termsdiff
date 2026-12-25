import { test } from "node:test";
import assert from "node:assert/strict";
import { diffReadings } from "../frontend/diff.js";

function reading(overrides = {}) {
  const base = {
    entitlement: "EXPLICIT", reward_kind: "TOKEN", kyc: "NOT_REQUIRED",
    entry_cost: "FREE", termination: "SILENT",
    change_notice: "NOTICE_PROMISED",
    flags: { deadline_stated: true, claim_process_stated: true,
             allocation_stated: true, snapshot_stated: true,
             region_restrictions: false, disclaimer_present: false },
  };
  const { flags, ...rest } = overrides;
  Object.assign(base, rest);
  Object.assign(base.flags, flags || {});
  return base;
}

test("identical readings: no material change", () => {
  const diff = diffReadings(reading(), reading());
  assert.equal(diff.verdict, "NO_MATERIAL_CHANGE");
  assert.equal(diff.severity, 0);
});

test("disclaimer landing is critical", () => {
  const diff = diffReadings(reading(), reading({
    entitlement: "DISCLAIMED", flags: { disclaimer_present: true } }));
  assert.equal(diff.verdict, "CRITICAL_CHANGE");
});

test("kyc added + deadline removed is material, severity 55", () => {
  const diff = diffReadings(reading(), reading({
    kyc: "REQUIRED", flags: { deadline_stated: false } }));
  assert.equal(diff.verdict, "MATERIAL_CHANGE");
  assert.equal(diff.severity, 55);
});

test("improvement only", () => {
  const diff = diffReadings(
    reading({ kyc: "REQUIRED", flags: { claim_process_stated: false } }),
    reading());
  assert.equal(diff.verdict, "IMPROVEMENT_ONLY");
  assert.ok(diff.severity < 0);
});

test("paid entry added is critical", () => {
  const diff = diffReadings(reading(), reading({ entry_cost: "PAID" }));
  assert.equal(diff.verdict, "CRITICAL_CHANGE");
});
