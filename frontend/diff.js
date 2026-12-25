// Browser mirror of the contract's deterministic diff rules.
//
// The contract is the source of truth; this copy exists so the demo mode
// can show exactly how a change would be classified, and so the rules stay
// inspectable without a deployment. tests/diff.test.mjs pins the behaviour
// to the same cases as the Python suite.

const ENTITLEMENT_RANK = { EXPLICIT: 3, IMPLIED: 2, SILENT: 1, DISCLAIMED: 0 };
const REAL_REWARDS = ["TOKEN", "STABLE_OR_CASH", "NFT"];

export function diffReadings(previous, current) {
  const changes = [];
  const add = (code, direction, weight, detail) =>
    changes.push({ code, direction, weight, detail });

  const drop = ENTITLEMENT_RANK[previous.entitlement] -
    ENTITLEMENT_RANK[current.entitlement];
  if (drop > 0) {
    add("ENTITLEMENT_DOWNGRADED", "ADVERSE",
      current.entitlement === "DISCLAIMED" ? 50 : 30,
      `Entitlement moved from ${previous.entitlement} to ${current.entitlement}.`);
  } else if (drop < 0) {
    add("ENTITLEMENT_UPGRADED", "FAVOURABLE", -20,
      `Entitlement moved from ${previous.entitlement} to ${current.entitlement}.`);
  }

  if (REAL_REWARDS.includes(previous.reward_kind) &&
      ["POINTS_ONLY", "NONE"].includes(current.reward_kind)) {
    add("REWARD_REMOVED", "ADVERSE", 40,
      `Reward kind moved from ${previous.reward_kind} to ${current.reward_kind}.`);
  } else if (["POINTS_ONLY", "NONE", "UNKNOWN"].includes(previous.reward_kind) &&
             REAL_REWARDS.includes(current.reward_kind)) {
    add("REWARD_ADDED", "FAVOURABLE", -20,
      `Reward kind moved from ${previous.reward_kind} to ${current.reward_kind}.`);
  }

  if (current.kyc === "REQUIRED" && previous.kyc !== "REQUIRED") {
    add("KYC_ADDED", "ADVERSE", 30, "Identity verification is now required.");
  } else if (previous.kyc === "REQUIRED" && current.kyc !== "REQUIRED") {
    add("KYC_REMOVED", "FAVOURABLE", -15,
      "Identity verification is no longer required.");
  }

  if (current.entry_cost === "PAID" && previous.entry_cost !== "PAID") {
    add("PAID_ENTRY_ADDED", "ADVERSE", 50,
      "Participation now requires payment, a deposit or staking real assets.");
  } else if (previous.entry_cost === "PAID" && current.entry_cost === "FREE") {
    add("PAID_ENTRY_REMOVED", "FAVOURABLE", -20,
      "Participation no longer requires payment.");
  }

  if (current.termination === "CAN_END_ANYTIME" &&
      previous.termination !== "CAN_END_ANYTIME") {
    add("TERMINATION_WORSENED", "ADVERSE", 20,
      "The operator can now end or change the programme at any time.");
  }
  if (current.change_notice === "NO_NOTICE" &&
      previous.change_notice !== "NO_NOTICE") {
    add("CHANGE_NOTICE_REMOVED", "ADVERSE", 20,
      "Terms can now change without notice.");
  }

  const flagRules = [
    ["deadline_stated", "DEADLINE_REMOVED", 25,
     "A stated deadline or end date disappeared."],
    ["claim_process_stated", "CLAIM_PROCESS_REMOVED", 25,
     "The stated claim process disappeared."],
    ["allocation_stated", "ALLOCATION_REMOVED", 20,
     "The stated amount or allocation disappeared."],
    ["snapshot_stated", "SNAPSHOT_REMOVED", 15,
     "The stated snapshot disappeared."],
  ];
  for (const [name, code, weight, detail] of flagRules) {
    if (previous.flags[name] && !current.flags[name]) {
      add(code, "ADVERSE", weight, detail);
    } else if (current.flags[name] && !previous.flags[name]) {
      add(code.replace("_REMOVED", "_ADDED"), "FAVOURABLE", -10,
        `Now stated: ${name.replaceAll("_", " ")}.`);
    }
  }
  if (current.flags.disclaimer_present && !previous.flags.disclaimer_present) {
    add("DISCLAIMER_ADDED", "ADVERSE", 30,
      "A disclaimer about rewards or future tokens appeared.");
  }
  if (current.flags.region_restrictions && !previous.flags.region_restrictions) {
    add("REGION_RESTRICTIONS_ADDED", "ADVERSE", 15,
      "Region restrictions appeared.");
  }

  const adverse = changes.filter((c) => c.direction === "ADVERSE");
  const severity = changes.reduce((sum, c) => sum + c.weight, 0);
  let verdict = "NO_MATERIAL_CHANGE";
  if (adverse.some((c) => c.weight >= 50)) verdict = "CRITICAL_CHANGE";
  else if (adverse.length) verdict = "MATERIAL_CHANGE";
  else if (changes.length) verdict = "IMPROVEMENT_ONLY";
  return { verdict, severity, changes };
}
