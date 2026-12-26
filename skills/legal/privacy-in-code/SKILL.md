---
name: privacy-in-code
description: Build the privacy and consumer-law parts of a product that live in code - consent, account deletion, export, retention, cookies, marketing opt-in, cancelling. Use on a card that collects, shares, keeps or deletes personal data. Not legal advice.
---

# Privacy in code

Most privacy trouble is ordinary code: a tracker that loads before anyone said yes, a
delete button that hides the row, a password in a log. This covers those. It doesn't
decide which laws apply or what a policy says. Those are the owner's questions: write them
under "Questions for me" and don't guess.

For the longer documents, the library also has `legal/data-inventory-mapping`,
`legal/retention-schedule` and `legal/dsar-processing`.

## 1. Say what is collected

For each new piece of personal data (anything tied to a person, an address or a device),
write one line in the card:

> what · why the feature needs it · where it is stored · who else gets it · when it is deleted

If "why" is "might be useful", don't collect it. If "who else" names a new service, that is
a stop: the owner has to agree to it and list it in the policy. Health, payment card,
biometric, precise location and children's data are always a stop.

## 2. Consent

- Nothing that isn't needed to run the page loads before a yes: analytics, ads, embedded
  video, chat widgets, fonts from another company. Block the script itself, don't only
  hide a banner.
- "No" is as easy as "yes": the same size, on the same screen. Nothing is ticked already,
  and closing the box isn't a yes.
- Keep what was agreed to, the wording's version and when. Changing your mind is as easy
  as agreeing was, and it stops the tracking.
- Honour the browser's `Sec-GPC: 1` signal as "don't sell or share".
- Marketing messages need their own unticked box, kept apart from the terms. Every message
  names the sender and has a way out that works in one step without signing in.

## 3. Deleting and exporting

- "Delete my account" is in the product, not an email address. It says what goes, what is
  kept and why.
- It removes or truly anonymises the person's rows everywhere: files, search, caches,
  analytics, the services you pass data to. A `deleted_at` flag alone isn't deletion; it
  needs a job that finishes the work, with a date.
- Records a law makes you keep, such as invoices, stay with the least in them.
- The export is the person's own data in a common format such as JSON or CSV, and nobody
  else's. Ask them to sign in again before either one.
- Each kind of data has a time limit and a job that enforces it.

## 4. Keeping it in

- Never in logs, error reports, analytics or web addresses: passwords, tokens, full card
  numbers, messages, emails. Log an id.
- Answers from the server name their fields. Don't send the whole record.
- What goes to an AI service is the least it needs. People are told when an AI answers
  them or made what they see.
- What people post can be reported and taken down.

## 5. Paying and leaving

The full price, the period and the renewal are shown before the button that pays.
Cancelling takes about as many steps as joining, in the same place. No hidden fee at the
last step, no invented reviews, no false countdown.

## 6. The pages must match

If the change makes the privacy policy, the cookie list or the terms wrong, say exactly
which sentence, and put it under "For the owner". Don't rewrite legal text yourself, and
never tell people something the code doesn't do.

## Prove it

Tests in the repo's own tool. Paste the results under "Evidence".

- **Before consent:** render the page with no choice made, and with "no". No tracking
  script, cookie or request to another company appears. With "yes" it does.
- **Changing it back** stops the tracking and removes its cookies.
- **Delete:** create a person with data in every table that names them, delete them, then
  search each table and store. Only what the page said would stay is left.
- **Export:** it holds this person's rows and none of a second person's.
- **Retention:** put in one row just inside the limit and one just past it, run the job;
  only the second goes. Run it again; nothing changes.
- **Logs:** run the flow with a marker such as `leak-check@example.com` and search what was
  logged. It isn't there.
- **Opt-out:** the unsubscribe link works signed out, and a second click doesn't fail.
- **Cancel:** a test goes from the account page to cancelled.
