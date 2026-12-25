// TermsDiff frontend.
//
// Demo mode (no contract address): labelled sample readings plus the
// offline diff engine, so the classification rules are inspectable.
// Live mode: reads/writes the deployed contract through genlayer-js;
// writes are signed by the visitor's own injected wallet. No key is held.

import { diffReadings } from "./diff.js";

const CONFIG = {
  contractAddress: "", // fill after deploying contracts/termsdiff.py
  network: "studionet",
};

const VERDICT_TONE = {
  CRITICAL_CHANGE: "bad",
  MATERIAL_CHANGE: "warn",
  IMPROVEMENT_ONLY: "good",
  NO_MATERIAL_CHANGE: "good",
};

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

// Illustrative patterns, not records about any named project.
const SAMPLES = [
  { sample: true, url: "https://points-season.example/terms",
    baseline: reading(),
    current: reading({ entitlement: "DISCLAIMED", reward_kind: "POINTS_ONLY",
                       flags: { disclaimer_present: true,
                                allocation_stated: false } }) },
  { sample: true, url: "https://dex-testnet.example/rewards",
    baseline: reading(),
    current: reading({ kyc: "REQUIRED", flags: { deadline_stated: false } }) },
  { sample: true, url: "https://builder-portal.example/how-it-works",
    baseline: reading({ reward_kind: "POINTS_ONLY" }),
    current: reading({ reward_kind: "POINTS_ONLY" }) },
];

const $ = (id) => document.getElementById(id);
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function renderCheck(record) {
  const diff = record.changes
    ? { verdict: record.verdict, severity: record.severity, changes: record.changes }
    : diffReadings(record.baseline, record.current);
  const changes = diff.changes.map((c) =>
    `<li>${escapeHtml(c.detail)} <span class="meta">(${escapeHtml(c.code)},
     weight ${escapeHtml(c.weight)})</span></li>`).join("");
  return `<article class="card">
    ${record.sample ? '<p class="sample">Sample diff, not on-chain</p>' : ""}
    <h3>${escapeHtml(record.url)}</h3>
    <p class="verdict ${VERDICT_TONE[diff.verdict] || "warn"}">
      ${escapeHtml(diff.verdict.replaceAll("_", " "))}
      <span class="meta">· severity ${escapeHtml(diff.severity)}</span></p>
    ${changes ? `<ul class="warnings">${changes}</ul>`
              : "<p>The reading did not change. Rewording alone is not a material change.</p>"}
  </article>`;
}

let clientPromise = null;
async function getClient(withWallet = false) {
  if (!clientPromise) {
    clientPromise = (async () => {
      const { createClient } = await import("https://esm.sh/genlayer-js@1.1.8");
      const chains = await import("https://esm.sh/genlayer-js@1.1.8/chains");
      return { createClient, chain: chains[CONFIG.network] || chains.studionet };
    })();
  }
  const { createClient, chain } = await clientPromise;
  const config = { chain };
  if (withWallet) {
    if (!window.ethereum) throw new Error("No injected wallet found.");
    const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
    if (!accounts?.length) throw new Error("The wallet did not return an account.");
    config.account = accounts[0];
  }
  return createClient(config);
}

async function readContract(functionName, args = []) {
  const client = await getClient(false);
  const raw = await client.readContract({
    address: CONFIG.contractAddress, functionName, args });
  return typeof raw === "string" && raw ? JSON.parse(raw) : raw;
}

async function loadRegistry() {
  if (!CONFIG.contractAddress) {
    $("mode-banner").textContent =
      "Demo mode: no contract address configured yet. The diffs below are " +
      "labelled samples computed by the offline rule mirror; snapshot/check " +
      "buttons are disabled until deployment.";
    $("registry-title").textContent = "Sample diffs";
    $("snapshot-button").disabled = true;
    $("check-button").disabled = true;
    $("registry").innerHTML = SAMPLES.map(renderCheck).join("");
    return;
  }
  $("mode-banner").innerHTML =
    `Live mode: contract <code>${escapeHtml(CONFIG.contractAddress)}</code> ` +
    `on ${escapeHtml(CONFIG.network)}.`;
  try {
    const [records, stats] = await Promise.all([
      readContract("list_checks", [0, 20]), readContract("stats")]);
    $("stats").innerHTML =
      `<span>${stats.total_snapshots} baselines</span><span>${stats.total_checks} checks</span>` +
      Object.entries(stats.by_verdict).filter(([, n]) => n)
        .map(([k, n]) => `<span>${escapeHtml(k.replaceAll("_", " ").toLowerCase())}: ${n}</span>`)
        .join("");
    $("registry").innerHTML = records.length
      ? records.map(renderCheck).join("")
      : "<p>No checks yet. Snapshot a terms page, then check it later.</p>";
  } catch (error) {
    $("registry").innerHTML =
      `<p class="status">Could not read the contract: ${escapeHtml(error.message)}</p>`;
  }
}

async function write(functionName, args, statusEl, doneText) {
  statusEl.textContent = "Waiting for your wallet, then for validators to " +
    "read the page independently. Consensus over a live page takes a while.";
  try {
    const client = await getClient(true);
    const hash = await client.writeContract({
      address: CONFIG.contractAddress, functionName, args, value: BigInt(0) });
    statusEl.innerHTML = `Transaction <code>${escapeHtml(hash)}</code> sent. Waiting...`;
    await client.waitForTransactionReceipt({
      hash, status: "ACCEPTED", retries: 60, interval: 5000 });
    statusEl.textContent = doneText;
    await loadRegistry();
  } catch (error) {
    statusEl.textContent = `Did not complete: ${error.message}`;
  }
}

$("snapshot-button").addEventListener("click", () => {
  const url = $("watch-url").value.trim();
  if (!url) { $("watch-status").textContent = "Enter the terms URL first."; return; }
  write("snapshot", [url, $("allow-resnapshot").checked], $("watch-status"),
        "Baseline reading stored.");
});

$("check-button").addEventListener("click", () => {
  const url = $("watch-url").value.trim();
  if (!url) { $("watch-status").textContent = "Enter the terms URL first."; return; }
  write("check", [url], $("watch-status"),
        "Check stored. The diff is in the registry below.");
});

$("lookup-button").addEventListener("click", async () => {
  const url = $("lookup-url").value.trim();
  const target = $("lookup-result");
  if (!url) { target.innerHTML = '<p class="status">Enter a URL first.</p>'; return; }
  if (!CONFIG.contractAddress) {
    const found = SAMPLES.filter((s) => url.includes(new URL(s.url).host));
    target.innerHTML = found.length ? found.map(renderCheck).join("")
      : '<p class="status">Demo mode only knows its sample pages.</p>';
    return;
  }
  target.innerHTML = '<p class="status">Reading history...</p>';
  try {
    const history = await readContract("get_history", [url]);
    const checks = (history?.checks || []).slice().reverse();
    target.innerHTML = checks.length
      ? checks.map(renderCheck).join("")
      : `<p class="status">${history?.snapshots?.length
          ? "Baseline exists, no checks yet." : "Nobody watches this page yet."}</p>`;
  } catch (error) {
    target.innerHTML = `<p class="status">Lookup failed: ${escapeHtml(error.message)}</p>`;
  }
});

loadRegistry();
