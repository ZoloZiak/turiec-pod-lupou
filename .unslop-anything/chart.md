# Chart: Turiec pod Lupou

Platform: web app (Next.js, Tailwind). Slovak-language civic transparency tool for the Turiec region.

## Top tasks
1. Look up a supplier (by name or IČO) and see what they earned from the town.
2. See orders and invoices over 10 000 EUR with no published contract (/kontrola).
3. Follow council votes and how the camps split (/poslanci, CouncilCircle, DramaSlope).

## Accepted decisions (do not re-flag)
- Indigo accent on the supplier profile profit card is a deliberate signal colour, not decoration. Surface itself stays flat (`bg-card`).
- Legend swatches (CouncilCircle, DramaSlope) are colour keys for chart categories, not status dots.
- Loading spinners (RpvsBadge) are loading indicators, not status dots. They use `motion-safe:`.
- Emoji in Telegram bot messages (Krtko alerts) are the bot's voice. They are plain text outside the UI, not icons.

## Rules for treating this app
- Do not touch data flow, Supabase queries, ETL logic, or share-link URLs.
- Tooltips (InfoIcon) must keep their text as the accessible content. Never put aria-label on the popover.
- Tracked caps labels are removed project-wide; keep labels in normal case.
