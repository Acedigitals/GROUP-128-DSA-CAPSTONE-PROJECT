# Build 8 debugging write-up

## Symptom

The in-memory repository sometimes offered a released seat to a later
waitlist member instead of the first attendee. SQLite appeared FIFO, and the
problem was more likely when multiple entries shared the same injected
`joinedAt` timestamp.

## Investigation

I reproduced it with three attendees joining at one fixed clock time. The
in-memory code sorted entries by `joinedAt` and then by random UUID. Because
the timestamps tied, UUID order—not join order—decided who was first. The
SQLite query already uses insertion `rowid` as its tie-breaker.

## Fix and verification

The in-memory repository now uses the insertion order of its `Map` for
waitlist entries, preserving FIFO when timestamps are equal. The Build 8
tests run the FIFO, offer-hold, and offer-expiry handoff scenarios against
both the in-memory and SQLite repositories.

## Lesson

An injectable clock makes boundary tests deterministic, but equal timestamps
must still have a deterministic insertion-order tie-breaker. Random IDs are
unique identifiers, not queue-order metadata.
