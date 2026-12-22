# The Journal — system flow

This guide explains how The Journal works in plain language. The owner runs
everything from one Studio. Readers create an account, read, join the
community, buy items and tickets, and receive rewards. All times are stored in
UTC and shown in Africa/Nairobi time. Money is whole Kenyan shillings.

## Sign-up with a username

```
Visitor -> Create account (display name, username, email, password)
        -> Server checks username rules and uniqueness
        -> Account created and signed in
        -> Reader home
```

Usernames are 3 to 20 letters, numbers or underscores, start with a letter, and
are unique ignoring case. Reserved words such as admin, owner and moderator
cannot be used. A username is a public identity; login still uses email.

Existing readers without a username get a suggestion from their name or email.
After their next login they see "Choose your username" and must confirm one
before using Community, checkout or rewards. Reading articles is never blocked.

## Login

```
Reader -> Email + password -> Secure session -> Return to the page they came from
Reader -> "Continue with Google" -> Same session flow
```

A reader can change their own username once every 30 days. The owner can change
any reader's username from Studio; every change is written to the username
audit log.

## Paywall and access rules

```
Article page -> Is it free or already unlocked? -> Yes: read
             -> Reader owns pass? -> Yes: read
             -> Reader has a credit? -> "Use a credit" -> read
             -> Single article purchase -> Paystack -> Webhook/verify -> read
             -> Otherwise -> Paywall
```

- Single article purchase unlocks that one article.
- A pass unlocks all paywalled articles, the library and the Community.
- A credit unlocks one article when the reader chooses "Use a credit".
- Complimentary access (rewards, gift codes, owner grants) unlocks content the
  same way and is always excluded from revenue.
- Buyers and members keep the access they already paid for.

## Payments

```
Reader starts checkout
     -> Server creates a pending payment with a reference
     -> Reader pays at Paystack
     -> Paystack webhook (primary path) confirms and fulfils once
     -> Reader returns to the return page
          -> "Confirming your payment..." with automatic retries (~30s)
          -> "Check again" button
          -> Success: access is active
          -> Still waiting: message with reference and copy button
```

The server checks the amount, currency and payment type against what was
ordered. The buyer is taken from the saved pending payment, never from the
email Paystack sends, because people sometimes pay with another email.

If something does not match, the payment is held as **Held for review** and
access is not granted. The owner sees the reason in Studio > Payments.

Status meanings:

| Status | Meaning | What the owner does |
| --- | --- | --- |
| Paid | Confirmed and fulfilled | Nothing |
| Confirming | Waiting for Paystack confirmation | Wait; the reader can check again |
| Held for review | Amount, currency or item does not match | Open the row and use **Re-check** |
| Failed | Payment did not succeed | Nothing; the reader can try again |
| Abandoned | Reader left checkout without paying | Nothing |

Use **Re-check** on a held payment to ask Paystack for the final result again
with the fixed rules. If it now matches, it is fulfilled exactly once. If the
payment was reviewed and is genuinely correct, use **Resolve manually** and
write the reason. The system records who resolved it, when and why, and never
grants twice.

## Community

```
Member -> Community (pass required)
       -> Generalized channels + private "Message the creator" thread
       -> Post, reply, react, mention @username, report
Owner / moderators -> "..." menu: delete, highlight, mute, remove, review reports
Owner -> Manage sheet: channels, membership, settings, theme
```

Removing someone from the Community affects only Community access. Their pass,
purchases and library stay untouched. Muted or removed members cannot be
tagged. Only the owner and staff can use @everyone.

## Shop orders and collection

```
Visitor -> Browse shop -> Add to cart (saved in browser)
Reader -> Checkout (login required) -> Paystack
       -> Webhook confirms -> Order paid -> Stock reserved/decreased
Owner -> Studio > Payments / Finance -> Fulfil order -> Collection or delivery
Reader -> Account > Orders -> Receipt and collection code
```

Only physical merchandise is sold. Delivery details are used only to send the
order.

## Event tickets and check-in

```
Owner -> Create event and ticket types -> Publish
Reader -> Event page -> Choose ticket -> Paystack (or free RSVP)
       -> Webhook confirms -> Ticket issued with code
Owner -> Studio > Events > Check-in -> Enter code
```

Sales close when the event ends. If an event has no end time, it ends at 23:59
on its start day. The owner can also stop sales when the event starts. A
payment started before the event ended is still fulfilled when it confirms.

## Rewards and gift codes

```
Owner -> Studio > Rewards -> Search @username, name or email
      -> Grant pass days, credits or articles; or create a gift code
Reader -> Account > Rewards -> See pass days, credit balance and expiry
       -> Redeem a gift code -> Reward added
       -> "Use a credit" on a paywall article
```

Rewards are complimentary: they never count as revenue. Readers get one
friendly line: "Rewards are complimentary gifts and are never counted as
revenue."

How rewards work (owner):

1. Find the reader by @username, name or email in Studio > Rewards.
2. Choose pass days, article credits or specific free articles.
3. Add a short note so the reader knows why they received it.
4. Or create a gift code and share the code directly.
5. Every grant appears in the reader's "My rewards" history and in the audit
   list; revoking a grant removes unused credit.

## Notifications

```
Mention, reply, reward or order update
     -> In-app notification created on the server
     -> Reader opens Notifications or bell menu
```

Community activity never sends email. Notifications are in-app only.

## Finance

```
Paid payments + paid orders (each currency separately)
     -> Studio > Finance summary, charts and transaction list
     -> Complimentary, failed, pending and held payments are excluded
     -> Net equals revenue because sales are final
```

The Refund Policy and Terms of Service hold the only no-refunds wording. Any
failed delivery or a cancelled event is handled directly between the owner and
the buyer.
