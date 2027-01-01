# End-to-end tests

They go through the built app in Chromium, once as a phone and once as a computer: sign up, scan,
check, save, edit, delete, undo, compare prices, export, forward by email, lose the connection, go on
after an update of the app, and delete the account.

```bash
npm run build
npm run test:e2e
```

Nothing real is touched. `start.ts` gives the app an empty database in `e2e/.data/`, and
`stand-in.ts` plays Cloudinary, OpenAI and Resend. The app's own code for those runs unchanged:
`redirect.mjs` and `fixtures.ts` send its requests to the stand-in.

A made-up receipt carries what a scan finds behind its picture (`receipt-file.ts`), so a test
decides what is read, how long it takes and whether it fails. So these tests say nothing about how
well a model reads; the bench does.

Words of buttons are kept in `fixtures.ts` where possible, and the tests look for amounts, stores
and addresses rather than sentences, so new copy rarely breaks them.

Chromium is not Safari. What only an iPhone can show (camera, share sheet, keyboard) is checked by
hand.
