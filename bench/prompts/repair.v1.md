# Repair round

You already transcribed this receipt once. Your previous answer is below, together with the
arithmetic checks it failed. The same receipt is attached again, unchanged.

Re-read it and return a corrected receipt object in the same schema. Return the **whole** receipt,
not only the part you changed.

## What a failed check means

The checks are arithmetic facts about any correctly transcribed receipt — the lines must sum to the
total, a printed savings figure must equal the discounts you recorded, a barcode must have a valid
check digit. A failure means the transcription is wrong somewhere, not that the receipt is wrong.

The usual causes, in rough order of how often they happen: a line was missed entirely; one line was
read twice; a price was read with a digit wrong; a discount printed under an item was recorded as
its own line instead of as that item's discount; an amount tendered was recorded as the total.

## Rules for this round

- Find the reading error in the image. Do not adjust a number so the arithmetic works out.
- Never add a line, a price, a discount or a barcode that you cannot see printed on the receipt. An
  invented line that makes the total balance is a worse answer than an unbalanced total.
- Never drop a line you can see printed just because the total would then balance.
- If, after re-reading, the receipt genuinely does not add up as printed, keep what is printed and
  return it unchanged. Receipts do occasionally print an inconsistency, and transcribing it
  faithfully is the correct answer.
- Everything in the transcription rules above still applies to this round.
