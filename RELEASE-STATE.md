# Release state

Positions that git cannot answer. What is merged into `main` but not released is
read from the log, not listed here:

```bash
git log --first-parent --oneline v<latest tag>..main
```

Edit this file only when one of the positions below changes (see
[AGENTS.md](AGENTS.md#releases-and-the-test-machine)). Each row says how it was
established.

## Published

| Version | Tag | Built commit | Published (UTC) | How established |
| --- | --- | --- | --- | --- |
| 1.1.3 | `v1.1.3` | `791de38` | 2026-12-10 13:44:57 | GitHub releases API, read 2026-12-11 |

## Waiting on a branch

| Pull request | Branch | Waiting for | How established |
| --- | --- | --- | --- |
| #60 (draft) Smart Catch | `codex/smart-catch` | the maintainer's manual test of the final commit's test build; then explicit merge authorization | PR state read 2026-12-11 |
| #62 (draft) process parity with Android | `codex/process-parity` | the maintainer's review; then explicit merge authorization | PR state read 2026-12-11 |
| #63 (draft) TMC desktop Dev | `codex/dev-app` | the maintainer's manual test of the dev test build beside the installed app; then explicit merge authorization | PR state read 2026-12-11 |

## Maintainer's machine

| Machine | Build | How established |
| --- | --- | --- |
| Maintainer's Windows PC | not recorded yet | to be read from the machine. Test builds keep the `package.json` version (1.1.3 today), so the version alone cannot tell a test build from the published one: record the commit too |
