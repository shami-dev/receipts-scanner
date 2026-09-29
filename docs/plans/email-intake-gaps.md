<!-- Each PR below runs in its own session on its own branch, with the model and effort named under its heading. Ship them in order: PR 2 depends on the per-result `index` PR 1 adds. -->

# Email intake: close the silent gaps

## Context

Forwarding receipts to `receipts+<token>@…` works, but three cases lose receipts or leave the user stuck:

1. **Silent losses.** Attachments 6+ are dropped by `.slice(0, MAX_ATTACHMENTS_PER_EMAIL)` with no record. An email where some attachments worked and others hit the daily cap (or failed) is marked `done`, so the failures never reach the To review list.
2. **No retry.** Once an email is recorded, a failure can only be fixed by forwarding again. We already store `provider_email_id`, so we can re-run it ourselves.
3. **Setting up auto-forwarding is blocked.** The user sets up a Zoho Mail filter with "Forward Email to" our address. Zoho then sends a confirmation email with a code that has to be pasted back into Zoho. Today that email becomes "no receipt attachment found", and its content is never shown.
   *Unblock today, no code:* Resend dashboard → Receiving → open the Zoho email → copy the code.

Reading receipts written in the email body is out of scope (all the stores used send attachments).

Three PRs, one per item, shipped in this order. Each is its own branch (see CLAUDE.md).

---

## PR 1: Show partial failures and attachments past the limit
**Model: Sonnet 5.5 · effort high.** Contained and well-specified: one new status value, one new failure reason, copy, and a row mapping.

- `app/lib/inbound-email.server.ts`
  - Keep every scannable attachment. Process the first 5, and record the rest as `{ ok: false, reason: "over-limit", message }`. Add `"over-limit"` to `InboundAttachmentFailure`.
  - Store each result's position in the scannable list (`index: number`). PR 2 depends on this.
  - The final status becomes `failed` (nothing worked, as today), **`partial`** (some reviews created and at least one attachment needs attention), or `done`. `duplicate` doesn't need attention, since that receipt is already saved.
  - `fetchFailedInboundEmails`: match `status IN ('failed','partial')` plus the existing stale-`processing` rule. Carry counts on `FailedInboundEmail`: `{ scanned, notScanned, reasons }`.
- `db/schema.ts`: add `"partial"` to the `inbound_emails.status` enum. SQLite text enums aren't a CHECK constraint, so confirm with `drizzle-kit generate` that no migration is produced.
- `app/lib/to-review-rows.ts`: partial rows get a message like "Email from X — 3 of 7 attachments were scanned; 2 were over the 5-per-email limit, 2 hit today's scan limit". Drafted to `docs/voice-and-tone.md`.
- `app/routes/to-review.tsx` `FailedEmailRowItem`: badge "Partly scanned" (warning tone) for `partial`, and keep "Nothing to scan" for `failed`. The panel title stays "Needs attention".
- Tests: extend `inbound-email.server.test.ts` (7 attachments → 5 processed and 2 `over-limit`; mixed ok/quota → `partial`; ok + duplicate → `done`) and `to-review-rows.test.ts`.

## PR 2: Retry button on emails that need attention
**Model: Opus 5.5 · effort high.** This is the risky one: a concurrency claim, a migration, merging results across runs, and a long-running action. Afterwards, run `/code-review high` on it.

- **Migration:** add `processing_started_at` (timestamp, nullable) to `inbound_emails`. The stale check in `fetchFailedInboundEmails` uses `coalesce(processing_started_at, received_at)`, so a retried old email isn't immediately treated as stale.
- **`retryInboundEmail(emailId, userId, source)`** in `inbound-email.server.ts`:
  1. **Atomic claim:** `UPDATE … SET status='processing', processing_started_at=now WHERE id=? AND user_id=? AND (status IN ('failed','partial') OR <stale processing>) RETURNING results, provider_email_id, from, subject`. No row means another run already claimed it, so it's a no-op.
  2. Refactor `processInboundEmail` to take `previous?: InboundAttachmentResult[]`. It re-lists attachments (fresh `download_url`s, which Resend expires after 1h) and skips indices whose previous result was ok. It then processes the next ≤5 non-ok indices, so "Retry" on an over-limit email scans the rest, and merges the results by `index`. `ingestReceiptBytes` already handles cost safety: an already-pending file returns ok at no charge, and a saved one returns `duplicate`.
  3. If listing fails (Resend no longer has the email, or an outage), the email goes back to `failed` / `transient` with the existing "try forwarding it again" copy.
- **Route** `app/routes/to-review.tsx`: new intent `retryEmail`. The action **awaits** the retry, like uploads already wait on extraction. The row's own fetcher shows a spinner, and revalidation then shows the new reviews or the updated row. If the request is cut off, the claimed row goes stale after 10 minutes and can be retried again. Build the source with the existing `resendAttachmentSource(config.RESEND_API_KEY)`, and use `readInboundEmailEnv()` to hide the button when email intake isn't configured.
- **UI:** a "Retry" button next to "Dismiss" on each row (not on `no-attachment` rows, since there's nothing to retry). Inline "Couldn't retry that email. Try again." on error, following the Dismiss pattern.
- **Tests:** claim is exclusive (second call is a no-op); previous ok indices are skipped; over-limit → the retry processes the next 5; list failure → `failed`/`transient`; merged results give the right status.

## PR 3: Show what a no-attachment email said (Zoho confirmation code)
**Model: Sonnet 5.5 · effort medium.** One API call, one stored field, one disclosure in the UI. The main care points are verifying the SDK method and rendering untrusted text safely.

- For an email with no scannable attachment, fetch its text with Resend's receiving "get email" call (verify the exact SDK method, likely `resend.emails.receiving.get`, against the installed `resend` version). Store a plain-text excerpt: whitespace collapsed, first ~600 characters, in `results.preview`. Add `getText` to the `AttachmentSource` interface (renaming it `InboundEmailSource`) so it stays testable.
- `to-review.tsx`: on `no-attachment` rows, add a "Show message" `<details>` with the excerpt as **plain text only**: no HTML, no auto-linking (React escaping is enough). This covers Zoho's code and any other stray mail, without parsing any one provider's format.
- Privacy: only stored for no-attachment emails; set `results.preview` to null on dismiss.
- Update the address card hint: "Setting up auto-forwarding? The confirmation email shows up here — open it to find the code."
- Tests: excerpt trimming, fetch failure still records `no-attachment` without a preview, and dismiss clears the preview.

---

## Verification (every PR)
- `npm run typecheck && npm run lint && npm test && npm run build`. The copy-lexicon and Tailwind interpolation tests are part of `npm test`.
- `code-reviewer` subagent after the changes (per CLAUDE.md).
- Manual on a preview deploy:
  - PR 1: forward an email with 7 receipt attachments → 5 reviews plus a "Partly scanned" row naming 2 over the limit.
  - PR 2: Retry on that row → the remaining 2 become reviews and the row clears. Double-click Retry → only one run.
  - PR 3: create the Zoho filter with Forward Email to the receipts address → the confirmation email appears with "Show message" containing the code → paste it into Zoho → forward a real receipt through the filter.
