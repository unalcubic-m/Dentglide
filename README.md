# Dentglide

Dentglide is a personal clinical assistant for dental clinicians, initially focused on prosthodontics. Built for one clinician on one Android phone, it brings patient records and treatment histories, appointments, treatment planning, laboratory returns, follow-ups, tasks, and calendar synchronization into one daily workflow.

The app opens in Turkish by default. To follow the English menu names in this guide, select **English** under **İşler → Ayarlar → Dil** on Android and in the Galaxy preview, or **İşler → Önizleme verileri → Dil** in the resizable preview.

## Brand identity

**Smooth clinical workflows.** Dentglide combines *dent*, from Latin *dens, dentis* (“tooth”), with *glide*, English for smooth, continuous movement.

The Abstract D mark uses a rounded silhouette and a curved cutout to suggest the contour of a tooth and a forward glide. Its single shape holds up at launcher and notification sizes. The palette pairs deep teal (`#123C49`) with pale mint (`#E5FAF5`). The clinical interface retains its existing colors.

The editable [SVG master](assets/brand/dentglide-icon.svg) defines the 108-unit icon layers as a background rectangle and a single compound path. The [concept contact sheet](assets/brand/exploration/contact-sheet.png) shows the three studies, and the [512 × 512 Play Store PNG](assets/brand/dentglide-play-store.png) is full bleed so Google Play can apply its own mask.

```sh
npm ci
npx playwright install chromium
npm run brand:generate
```

The generator renders from the SVG at fixed dimensions with Playwright’s Chromium. It writes the launcher PNGs, adaptive and monochrome layers, splash and notification vectors, web icon, store PNG, and contact sheet. Use the Playwright-pinned Chromium for reproducible output. Set `CHROME_PATH` to use another installed Chromium.

## Editable browser preview

The browser preview is for trying the Android app's mobile workflows during development. Run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open the [Galaxy S24 Ultra preview](http://127.0.0.1:5173/preview/s24-ultra.html) for a fixed 384 × 832 portrait view or the [resizable preview](http://127.0.0.1:5173/) to try other sizes. Vite reloads the UI as you edit. To view it from a phone on your local network, run `npm run dev -- --host 0.0.0.0` and use the network URL Vite prints.

The preview seeds fictional records and stores edits in the browser. Use the gear on **Work** to open **Settings** in the Galaxy preview or **Preview data** in the resizable preview and reset to the fictional fixtures.

| Screen or behavior | Where to edit |
| --- | --- |
| Today | [src/screens/Today.tsx](src/screens/Today.tsx) |
| Patients | [src/screens/Patients.tsx](src/screens/Patients.tsx) |
| Calendar | [src/screens/Calendar.tsx](src/screens/Calendar.tsx) |
| Patient Detail | [src/screens/PatientDetail.tsx](src/screens/PatientDetail.tsx) |
| Add Appointment, edit and reschedule | [src/screens/Appointment.tsx](src/screens/Appointment.tsx) |
| Patient, treatment, note, alert and response forms | [src/screens/PatientForms.tsx](src/screens/PatientForms.tsx) |
| Planning and availability | [src/screens/Operations.tsx](src/screens/Operations.tsx) |
| Tasks and expected responses | [src/screens/Work.tsx](src/screens/Work.tsx), [src/screens/Tasks.tsx](src/screens/Tasks.tsx) |
| Navigation and shared UI | [src/App.tsx](src/App.tsx), [src/components/ui.tsx](src/components/ui.tsx) |
| Colors, type, spacing and responsive layout | [src/theme.css](src/theme.css) |
| Fictional records | [src/storage/fixtures.ts](src/storage/fixtures.ts) |
| Validation, search, scheduling and ranking | [src/domain/model.ts](src/domain/model.ts), [src/domain/workflows.ts](src/domain/workflows.ts) |

## Workflow choices

- Open an appointment opening from **Today** or **Calendar** to call ready Active patients and then Assigned patients whose estimated visit fits. Booking part of a longer opening leaves the rest available.
- During a call, **Unavailable at this time** applies to that patient and interval. **Unavailable that day** excludes the whole date. Planning and opening suggestions share these answers. Use **Undo** to correct the latest response.
- On the appointment form the arrows show eligible times and days and remember the last eligible time viewed on each date. **Color key** explains how an offer would affect other Active patients’ draft times. An Assigned offer that pushes a draft beyond the day requires a one-second hold and release. Save the appointment separately once the patient accepts.
- Closing a treatment records its closure date and optional note. Active and Passive are set on the patient’s own edit form. Passive records stay searchable, and manual booking shows the Passive status.
- Assigned patients wait in **Planning → Assigned patients** until their first appointment is saved. The optional **Assignment date** is the date the hospital assigned the patient. The queue puts earlier assignments first and undated patients last. Saving a booking moves the patient to Active and keeps their assignment date.
- **Planning → Balanced draft** suggests provisional times for Active patients using their last completed visit and urgency. Treatment start dates enter the ranking once all relevant dates are confirmed. The next working day gives first choice to patients who can already book. Lab and task blockers can reserve time on later days. Tap a suggestion to open a prefilled appointment.
- **Planning → Patients missing next-session details** includes ready and blocked Active patients and Assigned patients. Each row shows the open blockers, with patients awaiting a reply in a collapsed section at the bottom. Saving a next step leaves the patient’s booking and open tasks intact.
- Appointments use the phone’s local date and time. Initial working hours are Monday–Friday, 09:00–17:00, and can be edited in **Calendar → Availability**. For a manually selected overlap, check **Ignore overlap for this booking** for each affected item, including closures. Dentglide records the confirmation under **Scheduling exceptions**. Manual booking records a separate reason for applicable working-hours exceptions, blocking tasks, and blocking waits.
- **Calendar** opens in **3 days** and remembers your choice of daily, three-day, weekly, or monthly view. Tap the month to jump to a date. **New appointment**, **Close for appointments**, and **Availability** open for the selected date. **Today** lists upcoming visits.
- Use the calendar view options to turn on **Working days only**. Calendar navigation skips days without working hours or patient appointments. Date-specific hours and all-day time off determine which dates count as working.
- On Android, allow calendar access once to show visible, locally stored events in **Calendar**, including events from synced Google calendars. Device events show as yellow busy time, and Dentglide checks for overlaps before saving a visit.
- Dentglide checks upcoming visits when the app opens, returns to the foreground, or receives an Android calendar change. **Current conflicts** lets you ignore an event for a specific appointment or use **View event** to open the matching Calendar entry.
- Under **Calendar → Device calendar events**, tap **Ignore event** to keep an event visible and stop it from blocking or warning about any booking. Recurring events are ignored as a series. **Ignored events** lists device-wide and appointment-specific ignores and lets you restore each one. The app stores event IDs locally and reads event details from Android.
- Set the **Appointment algorithm** in **Work → Settings**. New appointments use **Balanced draft** by default. **Always first** finds the earliest fitting time, and **Gap-preserving optimum** can keep a longer opening for another patient.
- **Appointment durations** sets the general duration and an optional first-visit duration for Assigned patients. A saved patient estimate takes priority. Open a gap from **Today** to compare patients by fit. If a shorter visit is appropriate, you can use the opening’s length for that booking and retain the patient’s usual estimate.
- **Change time** offers the day's first, last, and middle blocks based on actual working hours and the selected duration. The app uses spare minutes for gaps of up to 30 minutes between patients while keeping the same number of full visits available. **Previous/Next slot** steps through the blocks on the selected date. **Previous/Next available day** selects the first block on the nearest day that fits.
- In **Calendar → Availability**, set common hours for selected weekdays or override one date. Add a one-time break or a weekly break with an optional end date or occurrence count. Move or skip individual occurrences. The agenda highlights visits that overlap a break. Slot searches avoid breaks, time off, existing bookings, and accessible device calendar events.
- Add tasks for a patient or for the clinic from **Work**. Tasks have no due-date field. New patient tasks have **Block booking while this task is open** checked by default. Completing the task clears the hold, and reopening it restores the hold. Existing tasks carry over as regular tasks.
- The **Need attention** tile on **Today** counts open tasks. Open it to see the tasks, response reviews, and scheduled visits that have ended and still need a status update.
- On a patient profile, use **Expected responses → Add lab check** to track a **Laboratory return**. Every waiting response appears in **Response reviews** immediately if the review date is blank, or on the chosen date. **Block booking** holds the patient independently of the review date. Mark the response **Resolved** when it arrives or **Cancelled** when it is no longer expected.
- **Add patient** and **Daily Laboratory Check → Add Missing Patients / LabCheck Tasks** default new patients to Assigned. When saving a lab return for an existing Passive patient, choose whether to keep them Passive, make them Active, or move them to Assigned.

## Android build and verification

### Download a test APK on your phone

Every push to `main` builds a Dentglide debug APK after the unit tests pass. Sign in to GitHub on your phone, open [Build APK](https://github.com/unalcubic-m/Dentglide/actions/workflows/build-apk.yml), select the latest successful run, and tap the `.apk` under **Artifacts**. Open the downloaded file to install it. Each APK is available for 30 days. You can also start a build from the workflow's **Run workflow** button on `main`.

These builds use the package `com.dentglide.app` and a consistent test signing certificate so later builds can update earlier ones. The older `com.akisync.offline` app may also appear as **Dentglide** on your phone. Both can stay installed. Choose a new records folder when opening the GitHub build for the first time. The legacy database has a different format identifier. Keep the old app and its records until you have verified the migration.

### Build locally

Use Node 22 or another supported Node version (20+), JDK 21, and Android Studio or the Android SDK with API 35. Then run the build and open Android Studio.

```sh
npm ci
npm run android:sync
npm run android:open
```

To build a debug APK from the command line, run `./gradlew :app:assembleDebug` from `android` after syncing. The APK is generated at `android/app/build/outputs/apk/debug/app-debug.apk`.

You can copy the generated debug APK to your phone and open it there, or install it with ADB.

```sh
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

To run the app on an emulator, create an Android 15 (API 35) virtual device in Android Studio’s Device Manager and start it.

Dentglide installs under `com.dentglide.app`. The APK packages the frontend and icons for offline use.

On first launch choose or create a dedicated folder on the phone. Dentglide saves readable records in `Dentglide.sqlite` in that folder and uses `Dentglide-recovery.sqlite` to recover from an interrupted write. The selected folder is also the storage root for future patient images. To make a plaintext backup, close Dentglide and copy both SQLite files together. A new installation can open the copied folder.

Open **Settings** with the gear on **Work** to copy records to another folder or turn on the optional app passphrase. The passphrase is off by default. It only controls entry to the app. Anyone who can access the files can read the records.

Under **Work → Settings → Publish to Google Calendar**, choose **Set up publishing**, allow Android calendar access, and select your existing dedicated calendar, or create and sync a calendar named **Dentglide Appointments** for a new setup. Check the account shown before starting. Enable sync for the calendar on the phone and share it with the recipient in Google Calendar using **See event details**.

Dentglide publishes patient names and appointment times for scheduled and completed visits from midnight yesterday onward in the phone’s scheduling time zone. Earlier published events stay as history. **Saved to the phone calendar** confirms the Android write. Google syncs the change separately, including after the phone reconnects. **Pause publishing** stops writes and keeps the dedicated calendar excluded from Dentglide’s calendar and conflict checks. **Resume publishing** catches up within the current date window.

Under **Work → Settings → Import patient list**, open a JSON file with the format `dentglide-patient-list`, version `1`, and a `patients` array of `name` and `status` entries. Use `Active`, `Passive`, or `Assigned` for status. The review defaults to importing Active entries as Assigned. Clear **Import Active entries as Assigned** to use the statuses in the file. Matching names retain their existing records.

To permanently remove one patient and their linked records, open **Patients → [patient] → Edit patient → Delete patient** and confirm.

To restore an encrypted Dentglide backup, open **Work → Settings → Restore a backup from an older version**, enter its passphrase, confirm that it should replace the current records, and choose the file.

Use fictional data for debug builds. Use the following steps to verify changes on Android.

1. Open a fresh install in airplane mode, choose a folder, and add a fictional record.
2. Reopen the app and confirm that the file contains the saved record and that the app opens without a passphrase.
3. Enable a passphrase, verify the unlock screen, then turn it off and relaunch.
4. Copy the Dentglide records folder to a new location. Select the copy in a fresh installation and verify that the fictional patients and appointments appear.
5. With a test device connected, run `cd android && ./gradlew connectedDebugAndroidTest` to exercise the plaintext SQLite format and incomplete-write checks.
6. Using fictional visits on a dedicated Google calendar, check that a visit older than yesterday stays out of the first publish, while visits yesterday, today, and far in the future appear. Rename, reschedule, cancel, and delete visits, then retry and reopen Dentglide to check for duplicates. Move one published visit before the cutoff and check that its old in-window copy disappears.
7. Make a booking change offline, reconnect, and check the recipient’s Google Calendar Day and Week views. Pause publishing and confirm the local visit appears once and still occupies its slot. Add an overlapping event on another calendar and confirm that Dentglide flags it. Revoke calendar permission and verify that local saves still work and publishing can resume after permission is restored.

## Automated checks

```sh
npm run build
npm test
npx playwright install chromium
npm run test:e2e
```

The browser tests cover the first workflow with networking off after preview load, scheduling conflicts and exceptions, planning eligibility, and responsive layouts. They also run the packaged Android frontend offline against a simulated native bridge to exercise first folder selection, record copies, and the optional app passphrase.

## Copyright and licensing

Copyright © 2026 Dentglide. All rights reserved. See [LICENSE](LICENSE) for the terms that apply to this repository.
