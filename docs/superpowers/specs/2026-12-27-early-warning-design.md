# Early warning — design (approved 2026-12-27)

**Why:** one bad night already makes today easy. Several bad days in a row deserve a visible hint and
more than one easy day.

**Rule** (a rule of thumb, and the app says so): on at least 2 of the last 3 days, at least two of
resting heart rate (high), HRV (low) and sleep (short or poor) are off. The checks and the personal
normal range are those of the daily readiness.

**Effect:** a hint on Home names the signals. Today and tomorrow get no hard and no automatic long
session. What the athlete picks as a long session stays; races stay.

**Not included:** notifications, a history of warnings, an extra Claude call, a diagnosis.

**Approaches:** (a) computed on read from stored wellness, next to the readiness — chosen: no table,
always up to date. (b) stored warning with its own state — only needed for notifications or history.
