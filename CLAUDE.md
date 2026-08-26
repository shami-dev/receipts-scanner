# Receipts Scanner

## Conventions

- Tabs for indentation, Biome for lint/format (`npm run lint`, `npm run lint:fix`).
- Money is always integer cents — never floats — end to end.
- Server-only code lives in `*.server.ts` files.
- Every DB query is scoped by `userId`.
- Route types are generated (`./+types/*` via `react-router typegen`) — never cast with
  `as unknown`.
- `npm run typecheck` runs `react-router typegen && tsc`; run it (plus `npm run lint` and
  `npm run build`) before pushing.

## Working on this repo

- One roadmap item per branch. Never commit directly to `main`.
- Conventional Commit subjects; PRs are squash-merged, branch deleted after merge.
- PR body: What / Why / Verification.
- Deploys are Vercel-only (GitHub Actions runs CI, never a deploy).
- See `/commit-push-pr` for the end-to-end PR sequence.
- The `code-reviewer` subagent (`.claude/agents/code-reviewer.md`) runs proactively after code
  changes to check conventions above plus correctness, security, and maintainability.
- End every chat by updating memory (decisions, roadmap state, feedback worth persisting)
  before stopping — whether the chat ends at a shipped PR or just an approved plan.
