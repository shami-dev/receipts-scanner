# Receipts Scanner

## Conventions

- Tabs for indentation, Biome for lint/format (`npm run lint`, `npm run lint:fix`).
- Lint policy: `npm run lint` must be clean — the config runs stricter-than-recommended rules.
  No `any` (`noExplicitAny`), no non-null `!` (`noNonNullAssertion`), no parameter reassignment
  (`noParameterAssign`), throw only `new Error(...)` (`useThrowNewError` / `useThrowOnlyError`),
  no empty blocks (`noEmptyBlockStatements` — write a deliberate no-op as `() => undefined`).
  `console` is an error in app code — only `console.warn` / `console.error` are allowed;
  `scripts/**`, `bench/**` and `*.test.ts(x)` are exempt. Prefer a real fix over
  `// biome-ignore <rule>: <reason>`, and always give the reason.
- Never glue a Tailwind class to a template interpolation: write `` `px-4 ${tint}` ``, not
  `` `px-4${tint}` ``, and give the interpolated value no leading space. Tailwind's scanner reads
  `px-4${` as one token and emits no CSS for it — silently, since lint, types and build all pass.
  `app/lib/tailwind-class-interpolation.test.ts` fails on it.
- Copy follows `docs/voice-and-tone.md` (plain, calm, precise; Sign in not Log in, store not shop,
  item not line, "Couldn't …" errors with no vendor names). `app/lib/copy-lexicon.test.ts` enforces
  the word list with a per-file baseline that only ratchets down — a new hit fails, and so does
  a fixed file whose baseline entry wasn't shrunk.
- Money is always integer cents — never floats — end to end.
- Server-only code lives in `*.server.ts` files.
- Every DB query is scoped by `userId`.
- Route types are generated (`./+types/*` via `react-router typegen`) — never cast with
  `as unknown`.
- The extraction prompts (`app/lib/prompts/extract.v*.md`, live version picked by
  `EXTRACTION_PROMPT_VERSION` in `app/lib/extraction-prompt-version.ts`) and their schemas
  (`app/lib/extraction-schema.ts`, `app/lib/extraction-openai-schema.ts`) are shared with the
  bench, which imports them. Never copy them; never edit a prompt in place — its hash is what
  makes every stored bench run comparable, so a change is a new version plus a re-run.
- `npm run test:e2e` goes through the built app in a browser (run `npm run build` first), with
  stand-ins for Cloudinary, OpenAI and Resend. Words it needs are in `e2e/fixtures.ts`; when copy
  changes, change them there. See `e2e/README.md`.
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
