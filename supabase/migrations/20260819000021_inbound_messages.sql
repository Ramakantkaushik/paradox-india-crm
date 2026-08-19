-- Inbound messages to the Twilio number.
--
-- Why this exists: the number that places the calls can also receive SMS, and
-- nothing was listening. A business that replies "STOP" or "REMOVE" to the
-- number that just rang them was sending it into the void — while every report
-- promises that exact word will remove them. The gap was in the one direction
-- that matters most.
--
-- Note what this does NOT solve. The wa.me flow sends from the operator's own
-- personal WhatsApp, so replies to those arrive there and cannot be automated;
-- they still have to be marked by hand, which is what the DNC button is for.
-- This covers everything that comes back to the Twilio number itself.

-- Both enum additions live here alone. Postgres refuses to use a new enum value
-- in the transaction that added it, and the next migration needs 'sms' as a
-- column default, so the two cannot share a file.
alter type activity_kind    add value if not exists 'sms';
alter type outreach_channel add value if not exists 'sms';
