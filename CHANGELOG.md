# Dentglide changelog

## Unreleased

- Added availability-aware appointment calls on Android. Today and Calendar share opening selection, patient refusals carry through to Planning, and dated arrows show the expected impact on other Active patients. A color key explains the five outcomes.
- Grouped laboratory follow-ups and added per-job waiting times on Android and in the Galaxy preview.
- Added the Abstract D mark to the adaptive launcher icon, themed icon, splash screen, and reminder notifications.

## Initial repository snapshot

- Package the Android app under `com.dentglide.app`.
- Store records in a local SQLite folder with a recovery copy and an optional app passphrase. Support importing patient lists and restoring encrypted Dentglide backups.
- Manage patient profiles, treatment history, notes, alerts, tasks, and expected responses. Use Daily Laboratory Check to process lab returns and surface patients for booking.
- Book and reschedule visits with duration presets, availability and break rules, conflict checks, and suggested times. Review outstanding appointment outcomes from Today or Calendar.
- Show Android calendar events in the schedule and optionally publish visits to a dedicated Google Calendar. Support availability and daily lab reminders.
- Preview mobile workflows in a Galaxy S24 Ultra frame, with Turkish and English interface options.
