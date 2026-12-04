# Wellness detail: general guidelines with sources — Design (short)

Date: 2026-12-04 · Status: approved by owner in conversation ("perfekt mach das")

## Why
"Normal for me" is not enough: for metrics with population guidelines, show them too, backed by
peer-reviewed sources linked in the UI. HRV stays personal-only (owner).

## Decisions
| Metric | Shown | Chart | Sources |
|---|---|---|---|
| Ruhepuls | text: general 50–90 bpm (classic 60–100); trained endurance athletes ≥ 30 bpm normal | no lines (would flag athletes as "low") | Ostchega 2011 (CDC NHSR 41), Spodick 1992, Quer 2020, Sharma 2017, D'Souza 2014, Avram 2019 |
| Atmung | 11.8–19.2 /min during sleep | dashed lines | Natarajan 2021 |
| SpO2 | ≈ 95–98 % during sleep (> 60 y ≈ 93–97 %); brief dips to ≈ 90 % normal | dashed lines 95/98 | Gries & Brooks 1996 |
| Schlaf | ≥ 7 h per night | text only (chart shows score) | Watson 2015 |
| HRV | no general value, personal normal only | — | Shaffer & Ginsberg 2017 |
| Stress, Body Battery, Kalorien | nothing (Garmin's own scales / BMR needs age) | — | — |

- Guideline data (numbers, band flag, sources) lives once in `packages/shared`; texts in de/en.
- UI: "Allgemeiner Richtwert" row below the stats, sources in a collapsible list, each a DOI link
  (CDC URL for Ostchega), opened in a new tab.
- AI note prompt gets the guideline sentence so Claude doesn't contradict it. No new Garmin call
  (age-dependent SpO2 shown as text, not computed).
- All DOIs verified against Crossref on 2026-12-04.

## Approaches considered
- A — guideline as text + sources, dashed lines where a range fits ✅ (owner: "link die Sachen")
- B — second shaded band: two bands confuse with the personal band.
- C — guideline-based tile captions: would flag athletes; personal normal stays the caption.
