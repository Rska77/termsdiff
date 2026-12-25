# TermsDiff

**Did the terms materially change, decided by GenLayer validators rather
than by whoever runs a diff script.**

Campaign and platform terms change quietly. A rewards page that promised a
token in March can say "points create no right to anything" in June. A KYC
requirement appears after months of farming. A claim window disappears from
the text before it disappears in practice. A plain page-diff tool cannot
tell any of that from a redesign, because every rewording looks like a
change and the one sentence that mattered drowns in layout noise.

TermsDiff stores what a page *meant*, not what it looked like.

## How it works

1. **`snapshot(url)`** records a baseline. Validators fetch the page
   themselves with `gl.nondet.web.render` and reduce it to a structured
   reading in a closed vocabulary: six core fields (entitlement, reward
   kind, KYC, entry cost, termination rights, change-notice rights) and
   six evidence flags (deadline, claim process, allocation, snapshot,
   region restrictions, disclaimer). The leader's reading is stored only
   when every validator, after fetching and judging the page independently,
   reaches the same core reading, with one borderline flag of slack.
2. **`check(url)`** takes a fresh reading the same way and diffs it against
   the baseline with fixed deterministic rules. The verdict is one of
   `CRITICAL_CHANGE`, `MATERIAL_CHANGE`, `IMPROVEMENT_ONLY` or
   `NO_MATERIAL_CHANGE`, with every individual change named and weighted:
   entitlement downgraded, reward removed, KYC added, paid entry added,
   deadline removed, disclaimer appeared, and so on.
3. The baseline never moves on its own. Recording a new baseline is an
   explicit `snapshot(url, true)`, and baselines append rather than
   overwrite, so the history of what the terms said is itself evidence.

Free text never enters the agreed record, because honest models will not
produce the same paragraph twice. The classification is plain Python with
published weights, so anyone can recompute a verdict from two stored
readings. The fetched page is treated as hostile data throughout: fenced
as untrusted, rubric instructs the model to ignore instructions inside it,
and canonicalisation rejects anything outside the vocabulary.

## Why GenLayer

"Did the terms materially change?" is a judgment about subjective
legal-ish language, and the watched party writes the page. A single
operator's diff is an opinion with a cron job. Here no single validator's
reading is trusted, and the diff rules cannot drift with model mood
because the model never classifies anything - it only reads.

## Repository layout

- `contracts/termsdiff.py` - the self-contained Intelligent Contract
  (2 writes, 7 views).
- `frontend/` - dependency-free page. Demo mode shows labelled sample
  diffs computed by `frontend/diff.js`, a browser mirror of the contract's
  diff rules. Live mode reads/writes through genlayer-js with the
  visitor's own wallet.
- `tests/test_termsdiff.py` - 19 Python tests over URL normalisation, the
  closed vocabulary, the agreement rule, the diff classification and the
  registry behaviour.
- `tests/diff.test.mjs` - 5 Node tests pinning the browser mirror to the
  same cases.
- `docs/DEPLOY.md` - deployment steps and network choice.
- `docs/test-output.txt`, `docs/genvm-lint-output.txt` - recorded output.

## Run the tests

```bash
python3 -m unittest discover -s tests -v
node --test tests/diff.test.mjs
python3 -m venv .venv && .venv/bin/pip install genvm-linter
.venv/bin/genvm-lint check contracts/termsdiff.py
```

## Honest status

Not deployed yet. The local suites prove the deterministic rules; they say
nothing about how live validators read a real page, and this README will
be updated with the deployment address and the first real snapshot/check
pair once that happens. Known limits: one page per reading, a
12,000-character fetch bound, and login walls will read as mostly SILENT,
which the diff will report faithfully rather than guess around.

## Relationship to ClaimCheck

ClaimCheck audits what a campaign page promises at a point in time.
TermsDiff is the change primitive next to it: baselines and material-change
diffs that other tools can consume. Different question, different record,
same closed-vocabulary consensus discipline.
