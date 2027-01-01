# Voice and tone

How Receipts Scanner talks: in the UI, in errors, in email, and on the marketing page. Every
user-facing string follows this guide. The mechanical rules are enforced by
[`app/lib/copy-lexicon.test.ts`](../app/lib/copy-lexicon.test.ts), and review covers the rest.

- **Sources:** `README.md`, about 460 strings pulled from `app/` (September 2026), and a
  copy audit that found 38 inconsistencies.
- **Confidence:** high for the lexicon and punctuation, which were decided explicitly and are
  mostly enforced by a test. Medium for the tone-by-context matrix, which is inferred from the
  best existing strings.

## In one paragraph

The app handles someone's money and asks them to trust a model's reading of a crumpled
receipt. So it speaks like a careful bookkeeper who's on your side. It's **plain**: short
words, one idea per sentence. It's **calm**: no hype, no alarm, no exclamation marks. And it's
**precise**: it says exactly what happened, what it cost and what happens next. When something
goes wrong, it says what's safe before it says what failed.

## We are / we are not

| We are | We are not |
| --- | --- |
| **Plain.** Everyday words and short sentences. | **Technical.** Status codes, vendor names, "extraction schema failure". |
| **Calm.** Even when a scan fails or a limit is hit. | **Alarmed or chirpy.** "Oops!", "Hang tight", "Awesome!" |
| **Precise.** Real counts, real money, and what happens next. | **Vague.** "Something went wrong" with nothing after it. |
| **Honest about cost and consequence.** A scan spent, a photo deleted for good. | **Salesy.** "AI-powered", "effortless", "in seconds". |
| **On the user's side.** We say what's safe first. | **Blaming.** "Invalid input", "You did something wrong". |

### Plain
- **What it means:** anyone can read it in one pass. Everyday words, and no sentence doing two
  jobs.
- **Evidence:** "Forward a receipt email to this address." "Scan missed an item?" These are the
  clearest strings in the app, and they're the model to follow.
- **Avoid:** implementation words the user never sees: "extraction", "classify", "blob",
  "token", "schema". Say "read", "sort" and "photo" instead.

### Calm
- **What it means:** the volume stays level in every state. An error gets the same voice as a
  success toast.
- **Evidence:** "Your receipts are safe — only this page failed to load. Try again in a
  moment." This is the best error in the app. It says what's safe, then what failed, then what
  to do.
- **Avoid:** "Oops!", "hang tight", exclamation marks, and capitals for emphasis.

### Precise
- **What it means:** we name the real thing (receipt, item, store), the real number and the
  real consequence.
- **Evidence:** "Resume picks up where you left off — free. Start over spends 1 scan." "It
  leaves your dashboard totals, and the photo is deleted too. This can't be undone."
- **Avoid:** approximations when we know the number, and synonyms that make one thing sound
  like two ("shop" and "store", "line" and "item").

### Honest about cost and consequence
- **What it means:** scans are limited and deletes are permanent, so we say which one an
  action does before the user commits.
- **Evidence:** "Checking against your library — free, no scan spent." "That scan still
  counted, so trying again spends another."

## Voice is constant, tone flexes

Voice is the four traits above, and it never changes. Tone is how much we say and how warm
we are, and it adjusts to the moment.

| Context | Length | Warmth | Technical depth | Principle |
| --- | --- | --- | --- | --- |
| Button, badge, nav, heading | 1–4 words | Neutral | None | Name the thing or the action |
| Empty state | Heading plus one or two sentences | Warm | None | Say why it's empty and give the one next step |
| Error | One or two sentences | Reassuring | None | What's safe, what happened, what to do |
| Confirm dialog | Question plus one sentence | Neutral | None | Name the object and the consequence |
| Toast | One short sentence or fragment | Neutral, quiet for neutral outcomes | None | Confirm what happened |
| Inline hint or cue | One sentence | Neutral | Low | Point at the field and what to check |
| Marketing page | Short paragraphs | Warm, confident | Low ("How it’s built" can go high) | Show the item-level result, not the AI |
| Email | Two or three sentences | Neutral | None | One purpose per email, and the link |

## Lexicon

Use one word for one thing, everywhere. The guard test flags the "Not" column wherever it can.

| Concept | Use | Not |
| --- | --- | --- |
| Account | **Sign in** · **Sign out** · **Create account** | Log in, Log out, Sign up |
| The paper or file | **receipt** | "scan" as a noun for the object ("Discard this scan") |
| Daily allowance | **scans**, as in "3 of 20 scans left today" | receipt checks, credits, quota (in the UI) |
| Retailer | **store** | shop, merchant, vendor |
| Row on a receipt | **item** | line, line item, entry |
| The image | **photo** (PDF: **file**) | blob, image host, upload (as a noun) |
| What the model does | **read** ("We read the transaction date as…") and **sort** | extract, classify, parse |
| Where unsaved receipts wait | **To review** (a page name, so always capitalised) | queue, inbox, pending |

### Verbs that don't overlap

| Verb | Means | Example |
| --- | --- | --- |
| **Delete** | A saved receipt or an account, permanently | "Delete this receipt?" |
| **Discard** | An unsaved receipt, before it counts | "Discard 3 receipts?" |
| **Remove** | A row or filter. Nothing is lost beyond it | "Remove item", "Remove filter" |
| **Dismiss** | A notice or a failed email | "Dismiss email" |
| **Undo** | Bring back what was just saved or discarded | "Undo" |
| **Replace** | Swap one file or address for another | "Replace file", "Replace address" |

Don't let a button and its dialog use different verbs or different nouns. "Discard 3 scans"
must not open a dialog titled "Discard 3 receipts?".

### Brand and product names

- The product is **Receipts Scanner**, and it only appears in page titles, email and
  marketing. In the UI, say "the app" or nothing.
- Never name a vendor in user-facing copy: OpenAI, Cloudinary, Turso, Resend or Vercel. Say
  what happened to the receipt ("We couldn't read this receipt"), not which service did it.
  Log the detail with `console.error`.
- There are two exceptions. "How it’s built" on the marketing page is written for
  engineers, and it names the stack on purpose. The privacy page (`app/routes/privacy.tsx`)
  names every service that handles someone's data, because they have a right to know.

## Punctuation and format

- **Sentence case everywhere**, including headings, buttons, badges, dialog titles and page
  titles: "Forward receipts by email", not "Forward Receipts By Email".
- **Contractions always:** couldn't, don't, it's, you've. They sound like a person.
- **No exclamation marks.**
- **Full stops only on full sentences.** Buttons, badges, headings, labels and fragment
  toasts ("Changes saved") don't get one. A toast that's a sentence does ("Receipt saved.
  Here's the next one.").
- **No Oxford comma:** "PDF, JPEG, PNG or HEIC".
- **Dashes:**
  - Use a spaced en dash for ranges: "1–18 Aug", "€2–€5".
  - Use a spaced em dash for a break in a sentence, at most once per string: "Your receipts
    are safe — only this page failed to load."
  - Never use a spaced hyphen (" - ").
- **Ellipsis:** use "…" (one character) for in-progress states ("Signing out…") and for
  anything that opens a choice ("Custom range…"). Never use "...".
- **Quotes:** use curly apostrophes in prose. `&apos;` in JSX is fine.
- **Money:** always go through `formatCurrency` / `formatWholeCurrency` (`app/lib/format.ts`).
  Never build "€" strings by hand.
- **Dates:** en-GB day-month order, through `formatDate` / `formatReceiptDate`, or
  `dayMonth` for a day number. Never show `dd.mm.yyyy` or ISO dates.
- **Counts:** use `describeCount` for "1 item" / "3 items". Numbers are always digits, even
  under ten.
- **Spelling:** en-GB (categorised, itemised, colour, organise). The document is
  `lang="en-GB"`.
- **Device-neutral:** "choose files", not "from your computer". The app runs on phones too.
- **"Please":** don't use it. The instruction is enough ("Try again."), and repeating
  "Please" in every error makes it read like a form letter.
- **"We" and "you":** "you" is the user. "We" is the app, and only appears when the app did
  something the user should know about ("We read the transaction date as 3 Feb 2062").
- **Page names:** a nav label, the page's `<h1>`, its `<title>` and every link back to it
  use the same words. In running text:
  - Page names that are nouns go lowercase: "Back to receipts", "Back to dashboard".
  - Page names that would read as a verb stay capitalised: **Upload** and **To review** ("Go
    to Upload", "Open it again from To review").
  - The auth screens aren't pages in the nav. Their links name the action in lowercase: "Back
    to sign in".

## Pattern recipes

Every "Don't" below is a real string from `app/`, captured September 2026.

### Error

The shape is: **what's safe** (if anything is at risk), **what happened**, **what to do**.
Open with "Couldn't …". Leave out the vendor, the status code and "Please".

| Do | Don't |
| --- | --- |
| Couldn't save your receipt. Nothing was lost. Try again. | Could not store your receipt. Please try again. |
| Couldn't read this receipt. Try again, or try a clearer photo. | OpenAI declined to read "IMG_2231.jpg". |
| Couldn't upload this file. Try again, or choose a different file. | This file couldn't be uploaded to our image host. Try again, or use a different file. |
| Couldn't sign you in. Check your email and password. | Failed to sign in |
| Your receipts are safe — only this page failed to load. Try again in a moment. | An unexpected error occurred. |
| That's not a file we can read. Choose a PDF, JPEG, PNG or HEIC. | That file isn't a supported format. Please upload a PDF, JPEG, PNG, or HEIC receipt. |

A **page-level error** gets a heading ("Couldn't load your receipts"), one sentence of
reassurance and a single action ("Reload receipts").

A **field-level validation** message names the field and the fix in a fragment, with no full
stop: "Enter a store name", "Password needs at least 8 characters".

A **404** is one message, and every "not found" route uses it: "Page not found" plus "Check
the address and try again." The button says where it goes: "Go to dashboard", or "Go to home page"
signed out.

### Empty state

A heading that says what's missing (and a little warmth is fine), one sentence saying why or
what fills it, and one action.

| Do | Don't |
| --- | --- |
| **You're all caught up.** Scan a receipt on Upload and it waits here until you review it. [Go to Upload] | Nothing to show. |
| **Nothing to compare yet.** A product shows up here once you've bought it in two different months or in two stores. [Upload receipts] | No data. |
| No receipts match this search. | 0 results found! |

A filtered-empty state says what's filtered ("No receipts match these filters") and doesn't
repeat the first-run pitch.

### Confirm dialog

- **Title:** a question that names the object: "Delete this receipt?"
- **Body:** one or two sentences with the consequence, and "This can't be undone." when
  that's true.
- **Primary button:** repeats the verb and the noun from the title ("Delete receipt"). Never
  "OK" or "Yes".
- **Secondary button:** says what staying means ("Keep reviewing", "Cancel").

| Do | Don't |
| --- | --- |
| **Delete this receipt?** It leaves your dashboard totals, and the photo is deleted too. This can't be undone. [Delete receipt] | **Are you sure?** [OK] |
| **Discard 3 receipts?** Nothing from them is saved. [Discard 3 receipts] [Cancel] | [Discard scans] → **Discard 3 receipts?** |
| **Leave without saving?** Your changes to this receipt haven't been saved. [Leave] [Keep editing] | Unsaved changes will be lost! |
| **Keep your changes?** This receipt isn't saved yet. Keep your changes to finish it later from To review. [Keep changes] [Don't keep] ✕ | Save draft? [Yes] [No] [Cancel] |

### Toast

Confirm what happened in one short line.
- A fragment gets no full stop: "Changes saved", "Receipt deleted".
- If there's a second clause saying what happens next, write two sentences: "Receipt saved.
  Here's the next one."
- Neutral outcomes such as a discard get the quiet `neutral` tone, not `success`.
- What can be undone gets an **Undo** in its toast instead of a question before it. Then don't
  say that anything is gone.

| Do | Don't |
| --- | --- |
| Receipt saved | Success! Your receipt has been saved successfully. |
| Changes saved | Changes saved successfully. |
| Password reset. Sign in with your new password. | Password reset complete! Please log in. |

### Say it once

Before adding a line, look at what is already on the screen:
- A sentence doesn't repeat its button, its heading or the picture beside it.
- A count or a period is shown in one place, not in the heading and again under it.
- Two names that are the same word are shown once ("Bananas", not "Bananas / BANANAS").
- Nothing to say is left out, not said ("no fixed day").

### Badge

One to three words in sentence case with no full stop. It describes a **state**, not an
action. The tone colour carries the severity, so the words don't need to shout.

| Do | Don't |
| --- | --- |
| Ready to scan | READY |
| Already saved | Duplicate detected |
| Totals don't match | Error: mismatch |
| Not food | Non-Food Item |

### Button

A verb, or a verb plus a noun, in sentence case with no full stop. It names what happens, not
what the user is feeling. A loading state keeps the verb and adds "…" ("Signing out…").

| Do | Don't |
| --- | --- |
| Scan receipt | Submit |
| Save changes | OK |
| Sign in | Log in |
| Choose files | Browse… |
| Show all · Show fewer | See all · View all stores (for the same expand behaviour) |

Links that go somewhere say where: "Back to receipts", "Go to Upload", "View receipt".

## Enforcement

`app/lib/copy-lexicon.test.ts` scans every string literal, template literal and JSX text node
in `app/`. It reads templates whole, so `` `${from} - ${to}` `` counts as a spaced hyphen.

It skips:
- tests and the `dev.flow-*` galleries;
- lowercase single tokens such as `"quota"` or an import path, which are code values (the
  noun passed to `describeCount` is still checked);
- `console.*` calls;
- the one statement, property or attribute directly under a `// copy-lexicon-ignore: <reason>`
  comment. It doesn't cover the rest of the block. Use it for text a user never reads, like a model prompt or a
  thrown error that only reaches logs.

Each rule carries a `baseline` of the hits that existed before the guide, counted per file.
The check is exact, so it ratchets:
- A new hit anywhere fails.
- A file that gets cleaner fails until its baseline entry shrinks.

A copy sweep fixes its files and deletes their entries. When a baseline is empty, the rule is
fully on.

The test can't judge sentence case, noun choice ("receipt" vs "scan"), full stops or tone.
The `code-reviewer` agent checks new copy against this guide for those.

## Decisions

These were open when the guide was drafted and were settled on 2026-09-26.

1. **"Please" is banned.** It appeared 30 times, nearly always as "Please try again.", and
   it's the main thing that made errors read like a form letter. The `please` rule enforces
   it.
2. **Page names in running text.**
   - Noun page names go lowercase ("Back to receipts").
   - **Upload** and **To review** stay capitalised, because lowercase they read as verbs.
   - Auth links say "Back to sign in".
   - No "←" glyph, because the words already say "back".

   This replaces "Back to Sign in", "Back to upload" and "← Back to dashboard".
3. **Taxonomy names are plain English.** Subcategories are a closed list that non-native
   readers must understand at a glance: "Fruit & Vegetables", not "Produce"; "Cans & Jars",
   not "Canned & Jarred Goods". There is no "Uncategorized" subcategory — an item nobody
   could place waits on review until someone picks one. Money no item
   accounts for is "Not itemised" on the dashboard, and "Discounts" when it is less than nothing.
