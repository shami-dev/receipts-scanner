# Memory

What a session should know that is not obvious from the code, and would otherwise be
re-derived (or re-litigated) every chat. CLAUDE.md asks every chat to end by updating
this file.

**How to use it.** Append; don't rewrite. Record a decision once, with the reason that
made it — a decision without its reason gets reversed by the next session that finds it
inconvenient. Point at the code or the doc that holds the detail instead of restating it
here; this file goes stale the moment it duplicates something. Drop an entry when it
stops being true rather than leaving it to mislead.

---

## Roadmap state

| # | What shipped | PR |
| --- | --- | --- |
| — | Dashboard 2×2 grid, spacing rhythm, By month / By store / categories | #140–#144 |
| — | Transaction-year refusal; pending-save state held through navigation | #145, #146 |
| PR 2 | Batch failures named per row; one failed row dismissable on its own | #147 |
| PR 3 | `/upload` panel hierarchy + the `Toast` primitive | #148 |

Next up, in no fixed order:

- A dev-gallery entry for `Toast`. Deferred from PR 3 deliberately, not forgotten: the
  galleries are this repo's only visual review surface, and a `Toast` state would have
  caught the contrast bug below **if** someone had looked at it in dark mode. The wrinkle
  is that `.toast` is `position: fixed`, so in `/dev/flow-a`'s browser-frame mock it pins
  to the real viewport corner rather than inside the frame.

## Decisions

- **Money is integer cents end to end.** Never a float, in any layer. (CLAUDE.md)
- **The extraction prompt is versioned, never edited in place.** Its hash is what makes
  stored bench runs comparable, so a change is a new version plus a re-run. (CLAUDE.md)
- **A toast is for an outcome the user has already navigated away from; a `Panel` is for
  anything they must act on or read at leisure.** A toast is gone in six seconds, so it
  can never be the only place something is said. Rules and tones:
  `docs/design-tokens.md` § "Transient confirmations".
- **`/upload`'s panel hierarchy lives in `app/lib/upload-panels.ts`, not inline in the
  route.** Four sections can compete for the top of that page; the rules and every reason
  behind them are in that module's comments, and they are unit-tested there because the
  interaction is not otherwise reviewable without a browser.
- **The batch panel and the unfinished-reviews queue must not list the same draft twice**
  (every open batch row is also a pending review) **but hiding the queue wholesale was
  wrong**: drafts from an earlier sitting are not in the batch panel at all, so one stuck
  failure row could bury receipts the user still owed. The queue now lists exactly what
  the batch panel does not.
- **daisyUI re-declares `color` as well as sizes.** A `btn` inside a *filled* `alert` is
  painted in the page's ink, not the alert's, and needs `text-current`. This is how the
  toast's close button shipped at 1.15:1 in the night theme. See `docs/design-tokens.md`
  § "daisyUI components" — the same section already covers the sizing analogue.
- **Contrast is measured, not eyeballed.** The winter/night theme blocks in `app/app.css`
  and the docs carry measured ratios with dates. A change that passes in one theme can
  fail badly in the other: winter passed at 5.77:1 while night sat at 1.15:1, and a
  light-mode-only browser check missed it.

## Feedback

| # | What was reported | Status |
| --- | --- | --- |
| #4 | The discard confirmation banner pushed the page down and stayed all session | Closed by PR 3 — it is a toast now |
| #10 | Returning to `/upload` showed a stale batch panel with nothing to act on | Closed by PR 3 — the panel drops once nothing in it is actionable |
| — | The toast's `X` is not visible enough (dark theme) | Fixed after PR 3 — `text-current`, 1.15:1 → 10.4:1 |

## Working notes

- The last several PRs were driven from **remote** sessions (Claude Code on the web), not
  a local checkout — which is why this file did not exist until PR 3's follow-up. Remote
  sessions cannot reach a local memory store, so this file is the shared one.
- A remote session has no `gh` CLI; GitHub goes through the MCP tools instead.
- There is no DOM test environment (no jsdom, no Testing Library). Component tests assert
  server-rendered markup via `renderToStaticMarkup` — see `app/components/icons.test.tsx`
  and `app/components/ui/toast.test.tsx`. Anything needing real layout, timers or events
  is checked in a browser instead: `.env` with `DB_FILE_NAME` + `BETTER_AUTH_SECRET`,
  `npm run db:migrate`, `npm run dev`, and Playwright against `/opt/pw-browsers/chromium`.
- `/dev/flow-a`, `/dev/flow-b` and `/dev/flow-c` are dev-only galleries of each flow's
  states, built from the shared components with hard-coded props. They are the only way to
  review visual work without spending OpenAI or Cloudinary quota.
