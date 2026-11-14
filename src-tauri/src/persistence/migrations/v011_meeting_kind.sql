-- v11: a meeting has a kind, chosen when its recording starts. Never edit once released.
-- `virtual` (a call in Teams, Meet, Zoom...) records the microphone and system
-- audio; `in_person` records the microphone only and never opens the system
-- capture. Existing meetings were all recorded as calls, so they become `virtual`.

ALTER TABLE meetings ADD COLUMN kind TEXT NOT NULL DEFAULT 'virtual'
    CHECK (kind IN ('in_person', 'virtual'));
