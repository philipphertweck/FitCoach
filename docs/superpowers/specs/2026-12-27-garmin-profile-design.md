# Profile from Garmin — design (approved 2026-12-27)

**Why:** weight, heart rates and VO2max are typed in by hand although the watch knows them. Zones and
training load depend on them.

**What:** a button "Fill from Garmin" in Settings → Athlete Profile. It reads the current values and
puts them into the form. Nothing is stored until the athlete checks them and saves.

**Fields** (probed 2026-12-27, shapes only):

| Field | Endpoint | Note |
|---|---|---|
| Max and threshold heart rate | `/biometric-service/heartRateZones/v2` | entry with `sport` = `DEFAULT` |
| Weight | `/weight-service/weight/range/{from}/{to}?includeAll=true` | grams, newest of the last year |
| VO2max | `/metrics-service/metrics/maxmet/daily/{from}/{to}` | newest of the last 28 days |

FTP, height and sex are in none of them and stay manual. A value Garmin does not have leaves the field
as it is.

**Approaches:** (a) button fills the form — chosen: no migration, own values are never overwritten
silently. (b) update with every sync — always current, but needs a marker per field for own values.
