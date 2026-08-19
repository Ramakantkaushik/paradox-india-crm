-- record_share_view() logged the open as kind = 'report', which is not a member
-- of activity_kind, so the whole function raised and the view was never
-- recorded: the share link 500'd and view_count stayed at 0.
--
-- 'report_sent' already exists but means the opposite thing — that we sent it.
-- A business opening their own review is inbound and is the single most useful
-- signal in this system, so it gets its own value rather than being folded into
-- the send.

alter type activity_kind add value if not exists 'report_opened';
