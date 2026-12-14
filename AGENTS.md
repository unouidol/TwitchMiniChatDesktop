# Working agreements for coding agents

These instructions apply to the entire Electron/TypeScript repository.

## Before editing

- Read `CONTRIBUTING.md` and relevant parts of `docs/ARCHITECTURE.md`.
- Inspect the working tree; preserve unrelated work. Trace implementations and
  callers before changing APIs or adding services.
- State intended behavior, acceptance criteria, affected components, and checks.
  Separate current implementation, product requirements, proposals, and unknowns.
- Solve one coherent problem. Reuse existing owners; avoid parallel stores,
  controllers, speculative abstractions, unrelated upgrades, and backup sources.
- Keep business decisions in main-process services, IPC handlers thin, DOM work
  in the renderer, and shared contracts in `src/shared`. Update callers together.
- Validate untrusted input. Do not conceal mismatches with `any`, unsafe casts,
  non-null assertions, TypeScript suppressions, or blanket lint disables.
  TypeScript runs in `strict` mode: when a value cannot be null, make the type
  say so (narrowed locals, a typed reader that throws on missing markup)
  instead of a fallback that hides a missing value. Lint rejects `!` assertions.

## Account, security, and lifecycle invariants

- Keep access/session tokens in the main process, never renderer payloads, logs,
  fixtures, or committed configuration. Do not read credentials or
  `local.properties` unless explicitly needed for the authorized task.
- Preserve sandboxing, context isolation, web security, and disabled renderer
  Node access. Use explicit preload operations and validate IPC senders/payloads.
  Remote Twitch/PCG pages must not gain access to the privileged local bridge.
- Carry initiating account/channel identity through asynchronous work. Reject
  stale completions; never route results or actions to a newly selected identity.
- Switching accounts must preserve saved authentication, subject to provider
  validity, and keep PCG panels loaded. Do not introduce automatic panel closure,
  expiry, or eviction on selection. Panels are kept one per account and closed
  when the account is removed; `tests/e2e/memory.mjs` asserts no page is leaked.
- Keep PCG browser storage isolated per account. Browser and OAuth authentication
  are separate identities. Distinguish transient failures from revoked sessions.
- Every connection, view, window, timer, and subscription needs ownership and
  cleanup. Detaching is not destroying. Bound growing resources without violating
  the selection requirement; never replay chat/PCG commands on reconnect.

## Verification and handoff

- Use Node 24.22.3 and bundled npm 11.19.1 (`.nvmrc`; `engines` with
  `engine-strict` makes `npm ci` refuse other versions). Run `npm test`,
  `npm run typecheck`, `npm run lint`, `npm run deadcode`, and `git diff --check`
  as appropriate. Lint enforces zero warnings and unused-disable errors, but
  excludes CJS tests.
- Delete code without callers instead of commenting it out or keeping it for
  later; tests are not callers. `npm run deadcode` (knip) fails on unused files,
  exports, and dependencies. It cannot see the CJS tests, which load the compiled
  build: mark an export `@testseam` only when production code also uses it and a
  test reads it directly.
- Run `npm run test:e2e` for the Windows synthetic Electron UI/restart scenario.
  Keep its marked temp profile and local-only transports isolated; it is not a
  real-login or packaged-release test. Every change needs its own hosted result
  on its final commit before claiming CI success; an older run proves nothing
  about later commits.
- Visible state is not a completed operation. A test, or code that hands control
  to the next step, waits for the operation's own completion signal (a resolved
  promise, a status field written when the work finished), not for a button or
  label that changes when the work starts. Racing a restore against an unfinished
  sign-out produced a false failure that took three diagnostic runs to explain.
- Preserve temporary storage, synthetic sessions, HTTP substitutes, and the
  real-WebSocket guard. Do not launch authenticated services for automated tests.
  Add focused behavior coverage for auth, isolation, persistence, and lifecycle.
- Fix diagnostic causes. Do not filter warnings, stub away unexpected errors,
  downgrade rules, broaden ignores, or bypass CI failures. Experimental module
  mocking still emits a warning; a stable-runner migration is separate work.
- Substitute external boundaries, not the behavior claimed by a test. Handle
  failures deliberately and preserve useful causes without exposing secrets.
- Inspect complete/staged diffs, including new files and actual lockfile content,
  for unrelated changes, obsolete paths, duplication, and secret exposure.
  Justify new dependencies and keep manifests/lockfiles consistent.
- Update documentation to match actual behavior. Report commands, versions,
  results, diagnostics, and missing evidence. Documentation does not complete an
  unperformed acceptance check; local passes do not prove hosted CI or real login.
- Follow the delegated Git authority below. Release publication and repository
  settings changes still require explicit authorization.
- Releases go through `.github/workflows/release.yml` (build one commit into a
  draft with checksums) and `.github/workflows/publish-release.yml` (publish the
  draft after review in the `release` environment). Do not build release assets
  locally or upload them by hand; see `docs/windows-local-package.md`.

## Evidence and method

These rules come from the Android repository's `AGENTS.md` (`unouidol/TwitchMiniChat`,
`main-v5` at `f113c9b`), where each one was written after a concrete failure.
They apply here unchanged unless a sentence says otherwise.

- **Every claim states its provenance.** Say whether something was executed or
  reasoned about statically, and never let the two read alike. "Verified" comes
  with the counts that support it: tests run and failed, warnings by severity.
- **A verification holds at the moment it was made.** A rebase, a commit from
  another session, a merged pull request or an edit to the working tree between
  the check and the act it authorizes voids it. Re-run it immediately before
  that act instead of citing the earlier run.
- **Address a CI run by the exact SHA of the head, never by branch.** Read the head
  with `git rev-parse HEAD`, ask for `gh run list --commit <sha>`, and check that
  the SHA in the answer is the one asked about. A branch query can return the
  previous head's green run. Merge pinned to that head (`--match-head-commit`).
- **A missing value is asked for, never guessed.** An unresolved placeholder, a
  reference to something that does not exist, or a figure nobody measured stops
  the work until the maintainer answers. An invented value reads exactly like a
  measurement.
- **A delete never shares a command with the read that justifies it.** Check the
  read's result as a step of its own, then delete.
- **An interrupted verification step is open until it is rerun.** A run killed,
  timed out or aborted verified nothing; track it and rerun it before relying on it.
- **Before adding diagnostic instrumentation, name the recorded value that
  separates the healthy case from the faulty one.** If no recorded field can, the
  instrument is not ready.
- **Never read a file that holds secrets in full.** Extract only the line the task
  needs (for example one key from `local.properties`), so that no token or
  password reaches a transcript, a log or a summary.
- **Port from Android, do not extend it.** When a feature is ported from the
  Android app, anything Android does not do (an extra line of status, a history, a
  different default) is asked for before it is added (maintainer's ruling,
  2026-12-11). Differences the maintainer asked for are written next to the code
  with their reason.
- **No separate dev app on the desktop.** Unlike Android, development and manual
  tests run on the stable app, so a manual test exercises the same build, commit and
  profile that ships (maintainer's ruling, 2026-12-14; a dev flavor was built in
  PR #63 and closed unmerged for this reason). Test builds share the installed app's
  profile: close the installed app before starting one.
- **Never screenshot the accounts list without asking.** It holds accounts that must
  not be made public (maintainer's ruling for both apps, 2026-11-14). Android takes
  such screenshots only from its dev app; the desktop has none, so ask the
  maintainer each time.

### Tool behavior already diagnosed

Observed in the Android repository (see its `AGENTS.md` for the occasions); they are
properties of git and `gh`, not of a machine.

- `gh pr merge --delete-branch` deletes the **local** branch too, not only the remote
  one. Do whatever depends on the local branch before the merge.
- `git diff --quiet <a> <b> -- <path>` exits 0 ("identical") when the path exists at
  neither commit. Compare blobs instead: `git rev-parse -q --verify <rev>:<path>` on
  both sides must print the same object name.
- With a ruleset that requires branches to be up to date
  (`strict_required_status_checks_policy`), the second of two pull requests is
  refused after the first merges, although its own run passed. `gh pr update-branch
  <n>` makes a new head; wait for CI on that exact head, then merge pinned to it.

## Releases and the test machine

`RELEASE-STATE.md` is the source of truth for positions git cannot answer: what is
published, what waits on a branch and behind which condition, and what the
maintainer's machine runs. What is merged but unreleased is read from the log
(`git log --first-parent v<latest tag>..main`), not copied into the file. Edit the
file only when one of its positions changes, and record the machine's build from
the machine, not from intent.

Every release has a manual test plan, `docs/releases/<version>-manual-plan.md`,
written before the release build and executed by the maintainer on the draft
release's own assets: install over the published version and confirm the update
keeps profiles and accounts, then one numbered step per change with its expected
observable result. Record each step's outcome in the plan. A step not executed
stays open, and the draft is not published while one is open unless the
maintainer says so. Never rebuild between that test and publication: the
published assets are the tested ones.

## Language

- Code, comments, identifiers, user-visible text, commit messages, PR titles and
  descriptions, and repository documentation are in English. Quote on-screen
  labels and log lines verbatim, in backticks.

## Git ownership and repository maintenance

- The user delegates day-to-day Git organization and maintenance to the coding
  agent. Take responsibility for a coherent, recoverable history and an orderly
  repository; do not leave this coordination to the user. Within requested work,
  this includes feature-branch creation, logical commits, normal pushes, draft PR
  creation/updates and verified merged-branch cleanup without repeated approval.
- Before Git mutations, inspect the branch, working tree, index, upstream and
  relevant PRs. Preserve existing/unrelated work and unpublished commits. Verify
  the actual remote integration branch; current documentation names `main`.
  Treat "stable" as a release/integration target to verify, not permission to
  invent or rename a branch. Do not add permanent development/release branches
  without an actual workflow need.
- Use short-lived, descriptive `codex/<topic>` branches and reuse a suitable
  existing branch/PR for the same change. Keep unrelated topics separate. If PRs
  depend on one another, record their bases and merge order explicitly.
- Checkpoint completed, validated increments promptly instead of accumulating
  multiple features in an uncommitted working tree. Keep each commit coherent
  and revertible, including its relevant tests/docs. Use concise English commit
  subjects describing the change; do not fabricate independent commits by
  splitting tightly coupled code into broken intermediate states.
- Inspect the actual staged diff, new files and lockfile before every commit;
  stage only the intended changes. Keep secrets, authenticated profiles,
  generated binaries, dependencies and temporary evidence out of history.
- Push ordinary feature-branch updates for remote recovery and keep draft PR
  titles/descriptions aligned with final scope, dependencies and observed checks.
  Distinguish local results, exact hosted commit/run evidence and manual checks.
  Never call work ready because a draft exists or an older CI run passed.
- Integrate into `main`, a verified stable/release branch, or publish a release
  or tag only with explicit user authorization, appropriate review and passing
  required checks for the final candidate. Resolve failures at their cause;
  never bypass branch protections or weaken checks to obtain a merge.
- Prefer follow-up commits and `git revert` for shared history. Do not force-push,
  rewrite published history, retarget release tags, discard work or delete
  unmerged/unique work without explicit authorization. Do not change repository
  protections, visibility, access or global Git configuration as routine cleanup.
- After an authorized merge, synchronize the integration branch without losing
  local work and remove only branches verified merged with no unique/unpublished
  work or dependent PR/worktree. Preserve historical backup/spike branches until
  their ownership and purpose are established. Report branch/commit/PR, CI status
  and outstanding work accurately; never claim a clean tree without checking.
- Use the [Git workflow in CONTRIBUTING.md](CONTRIBUTING.md#git-workflow) for the
  operating sequence and official reference material.

## Rules and the checks that enforce them

A rule without a check is a request. When adding a rule, add or name its check;
when a check is removed, the rule becomes advisory and must say so.

| Rule | Enforced by |
| --- | --- |
| Node 24.22.3 / npm 11.19.1 | `engines` + `engine-strict` in `.npmrc`; CI setup-node and runtime check |
| No `any`, suppressions, `!` assertions; strict types | `tsc` with `strict`; ESLint recommended + `no-non-null-assertion` |
| No code without callers; declared dependencies | `npm run deadcode` (knip) in the quality job |
| IPC handlers validate the sender | `tests/ipc-sender-validation.test.cjs` registers every handler |
| PCG panels kept one per account, none leaked | `tests/e2e/memory.mjs` in the Windows E2E job |
| Chat rows bounded | `tests/e2e/chat-cap.mjs` and `tests/chat-search.test.cjs` |
| Release only from a reviewed draft of a `main` commit | `publish-release.yml` gate and checks |
| Merge into `main` only with CI green on an up-to-date head; no deletion or force-push of `main` | ruleset `main: CI required, branch up to date` (id `29460299`), see `CONTRIBUTING.md` |
| Manual test plan executed before publishing | review only |
| Evidence and method rules | review only |
| Tokens never reach the renderer, logs or fixtures | review only (no automated check) |
| Language, comments, documentation accuracy | review only |

## Review findings

Report concrete locations, triggering sequences, and consequences. Flag
cross-account/stale results, destructive handling of transient failures, unowned
resources, duplicate ownership, hidden diagnostics, and success-shaped failures.
Separate confirmed defects from hypotheses; avoid style-only review findings.
