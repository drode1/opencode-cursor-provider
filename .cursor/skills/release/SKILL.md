---
name: release
description: Release cursor-opencode-provider from main (version bump, changelog finalize, GitHub release verification). Use whenever the user asks to release, ship, publish, bump the version, cut a v* tag, or push a release of this package — even if they only say "release". Work on main only; never open a PR.
---

# Release cursor-opencode-provider

Release from `main` only. Never open a PR. Never print secrets. Never edit policy docs (`AGENTS.md`, `CONTRIBUTING.md`, `docs/review-rules.md`, `.greptile/`).

The release is two commits, in order. Do not fold them into one.

1. **Pre-release fixes.** Pricing and image mapping, the coverage fixture, the offline pricing snapshot, generated `src/pricing-data.ts` and `src/image-input-data.ts`, and any test or skill fix the gates require. User-facing changelog lines stay under `## [Unreleased]`. This commit does not change `package.json` `"version"` and does not rename `[Unreleased]`.
2. **Version bump.** `package.json` version and the changelog heading only. Commit message `release: vX.Y.Z`. Do not tag in this commit.

On any failed gate, stop and report. Do not fix product code in this skill except the pre-release mapping and fixture updates in commit 1.

## 1. Preconditions

1. Check out the latest `origin/main` (fetch, fast-forward or reset only if the working tree is clean and the user is already on main).
2. Look up CI for that commit. If a run is in progress, wait until it finishes. Stop and report if the finished run is not green.
3. Stop and report if `CHANGELOG.md` `[Unreleased]` is empty (no user-facing entries to ship).

## 2. Gated checks

Run all of these before commit 1. Stop and report on any failure.

```bash
bun install --frozen-lockfile
bun run generate:pricing && bun run check:pricing
bun run generate:images
bun run typecheck
bun test
bun run test:node-http2
bun run build
bash scripts/live-test.sh
```

`generate:images` needs a Cursor credential: `CURSOR_API_KEY`, else the active Cursor login of OpenCode. It probes each model Cursor lists once, when that model has no recorded result. It does not retest a recorded model unless `--model <id>` or `--all` is requested, and it does not drop ids the account does not list unless `--prune` is requested. A failed or unclear probe changes nothing: an untested model is tried again next time, and a retested one keeps its previous result. Rerun until exit 0.

Pricing: `generate:pricing` warns about models that are new in the docs and leaves them without a price. Map each one whose id the docs or the live model list confirm in `scripts/generate-cursor-pricing.ts`, add the wire id to `test/fixtures/cursor-pricing-models.txt`, and update the offline snapshot under `test/fixtures/pricing-offline/` so the saved inputs regenerate `test/fixtures/pricing-data.snapshot.ts` (`--output`), the prices the tests run on. A changed price alone needs no snapshot update:

- pricing bullet in `pricing.md`
- context stub in `context.md`
- model page in `pages/<slug>.html`, where `<slug>` is the wire id with dots replaced by hyphens
- `notes.html` when a note changes a long-context threshold

Regenerate until `bun run generate:pricing` exits 0 and the offline pricing tests pass. Commit this mapping with commit 1, before the version bump (`publish.yml` requires the mapping on main before the version commit).

Live test: `bash scripts/live-test.sh` runs the pong smoke test against the built plugin with the latest OpenCode, for both majors. `--narration` is the only flag; do not pass `--live` (this script ignores it; `--live` belongs to `scripts/isolated-check.sh`). Require `PLUGIN_INIT_COUNT=1`, a passing `LIVE_TEST`, and per-call token stats by category plus a total.

Push commit 1 to `main` and wait until CI on that commit is green before commit 2. If CI fails, fix with another pre-release commit and wait again. Do not bump the version until that CI is green.

## 3. Decide the bump

From commits and `[Unreleased]` entries since the last `v*` tag:

| Kind | When |
|------|------|
| **minor** | Any new user-facing feature, option, env variable, model, or provider capability |
| **patch** | Only fixes, pricing/model-data updates, docs, tests, or internal changes |
| **major / breaking** | Never bump. Stop and report that a manual major release is needed |

Re-check this after commit 1. A pricing-only addition is a patch; an Unreleased feature still makes the bump minor.

## 4. Version-bump commit

1. Set `"version"` in `package.json` to `X.Y.Z`.
2. In `CHANGELOG.md`, rename `## [Unreleased]` to `## [X.Y.Z] - YYYY-MM-DD` (UTC date) and insert a fresh empty `## [Unreleased]` above it.
3. Commit as `release: vX.Y.Z` and push to `main`. This commit contains only the version and the changelog heading.

Do not tag. Do not include mapping, fixture, test, or skill fixes in this commit.

## 5. Wait for the Release run

The push of the version commit starts the Release workflow. It checks the commit once, builds the packages next to that check, and only when both are green creates tag `vX.Y.Z` on the built files and the GitHub release. Do not tag by hand.

Wait until every job of that run has finished green. If a job fails, stop and report. Rerunning the failed jobs is safe.

## 6. Verify the release

Confirm that tag `vX.Y.Z` exists, its commit names the version commit as its source, and the GitHub release carries `cursor-opencode-provider-X.Y.Z.tgz`.

## Report

Briefly report: version and why patch or minor, check results, both commit SHAs, tag, and Release run URL.
