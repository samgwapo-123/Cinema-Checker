# Cinema Checker status

Application and test baseline at `be8ad2c`. See [README](README.md) for daily use and [HANDOFF](HANDOFF.md) for the next three tasks. The commit guide tracks application changes and their tests. Documentation-only revisions may follow this baseline.

| Area | State | Evidence or remaining work |
| --- | --- | --- |
| Reporting and Excel | Implemented | Backdated entries reorder day blocks. Save & Copy refreshes the latest closing. The date selector preserves historical totals. |
| Missing reports | Implemented | A modal asks for the earliest missing day, supports scan or manual entry, and resumes after dismissal. This is an in-app dialog, independent of installation. |
| Printout preview | Implemented | Rotated photos fit the scan and review frames. Automatic orientation and table straightening operate on the working copy. |
| Supabase | Previously deployed | See the historical live checks below. Recent browser tests used a simulated backend. |
| Mobile installation | Deployed | Optional Android installation, iPhone instructions, in-app browser help and Settings entry. Verify on actual phones. |
| Offline and updates | Deployed | Static asset cache, account-specific queue, version checks, conflict backup and a Home update prompt. |
| Rollout | Hosted | [Cloudflare Workers](https://cinema-checker.psalm-dev.workers.dev/) builds main with both public Supabase variables. Supabase Auth redirects are configured. Verify email delivery and device installation. |

## Local verification
- **Mixed screenings.** Ten Chrome tests passed with a simulated backend. Three live or production-preview tests were skipped. The December 27 screenshot and the photo portion alone yielded four screenings, 133 regular, 17 senior and one PWD admission, ₱44,072.60 gross and no special passes. The printed net was unreadable to OCR. Check net against the paper. The December 25 and 26 samples still passed.
- **Mobile scanner and voided dates.** In the previous run, nine Chrome tests passed against a simulated backend. Three tests require separate live or offline configurations. The folded December 25 sample yielded 390 regular, 37 senior and 14 PWD tickets across four screenings, 441 admissions and ₱128,809.20 gross. This fallback checks standard categories against screening admissions and both day counts plus day gross. It leaves unreadable printed net blank. The original free-pass sample still passed. A simulated camera stream stopped on capture and cancellation. A December 27 test voided the 26th, filled the 25th and replaced the 26th using version history.
- **Production preview.** Two tests passed in Chrome with simulated API responses. The offline test disconnects after first login, saves a movie and reviewed figures, checks backup and sign-out protection, advances the clock past token expiry and reloads. It exports Excel, reads the reference photo locally, reconnects, refreshes the session, checks one movie and report write and retains a conflicting edit. The second test checks iPhone instructions using a simulated user agent. Native installation and live sync still need device testing.
- **Earlier OCR baseline.** All six simulated-backend tests passed with one worker and the local reference photo. The live-only account test was skipped. Both normal and delayed scans used real on-device OCR in Chrome. The normal run reached review in 22.8 seconds. This measurement is specific to the test machine.
- **Timeout investigation.** The original suite failure did not capture the slow stage. Both the app and the test used fixed 90-second deadlines. Advancing the page clock by 50 seconds during worker loading and another 50 during language loading reproduced cancellation even when the scanner was advancing. The same test now reaches review with the expected figures. The timeout resets when table preparation finishes or a worker stage advances. Repeated progress values are ignored. A separate 91-second simulated stall confirmed that manual entry remains available. The browser test now checks for a scanner error as well as a review date.
- At this baseline, all 32 Node tests passed and the production build succeeded. Vite warned about large bundles. The figures below describe local results, with separate live checks recorded later in this document.
- The Chrome reminder test uses December 28 in Manila. It checks December 25–27 in order, scan navigation, keyboard focus, Escape, deferral, reload and completion before today.
- The reference-photo test uses a simulated backend and asserts that no report or photo is uploaded. It checks four rotations at 1280×900, 812×375 and 375×812 before running OCR once. It also checks review layout and the date mismatch warning. The photo yielded 202 regular, 41 senior, 9 PWD and 3 free monitoring passes, 255 admissions and ₱72,358 gross. The [printed net discrepancy](RULES.md) still requires acknowledgment.
- The strict TypeScript and Vite build produced a 7,177,829-byte spreadsheet bundle before compression. The worker caches it for offline use, and the app loads it on Open Excel. The largest individual OCR asset was 3,905,767 bytes. All 97 files listed by the generated production worker existed in `dist`.
- Node tests cover the exact closing text, rolling corrections, snapshot pricing, rounding, private records, duplicate protection, special tickets, OCR input constraints and Excel formula/style round trips.
- Chrome at 375 px and 1280 px covers authentication, creating a movie, saving and copying, reload, correcting a record and editing the same day through Univer. Supabase requests use an in-memory fixture. PostgreSQL tests use PGlite with simulated Auth and Storage.
- Original local references were read without edits. No sample rows are seeded. The weekly importer recognized 26 populated days in the reference workbook.

## Live Supabase verification

These results come from an earlier live QA session. They document the state at that time. This documentation pass did not rerun live writes or check the current dashboard.

Cinema_Checker has four migrations and the checker-auth Edge Function deployed. The local app uses the project's publishable key from ignored .env.local. Live Chrome tests passed registration without email verification, password reset by code, login, replacing codes, signing out and the reporting workflow through the reload after a spreadsheet correction. Two disposable users tested private images, denied access, duplicate and stale saves, financial validation, independent assignments, historical pricing, audit history and void/restore.

Cleanup checks found zero QA accounts, assignments, images or temporary policies. All eight public application tables have RLS. The security advisor flags the two server-only tables with no client policies. This intentionally denies browser reads and writes. Health checks were clear. Performance reported two unused indexes.

## Still to verify
- Test camera capture on target phones and additional formats. The supplied sideways Detailed Distributors Report passed local upload, OCR, field review and closing preview with a simulated API. New layouts and advance or fee rules need more examples.
- The Supabase dashboard confirmed the production root as both Site URL and the only allowed redirect. Custom SMTP is disabled. Verify real email delivery and physical cross-device use. Email verification and reset callbacks passed with simulated email links. No test mail was sent.
- Test the exported file in the intended Excel version. Import transfers ticket counts and supported pass rows one day at a time. The app does not recreate arbitrary workbooks, macros or extra sheets.
- Verify HTTPS installation, clipboard access, profile links and app updates on the approved host. Confirm real-device behavior for shared links opened from Messenger.

## Rollout planning

1. Keep the [Workers build settings](README.md#cloudflare-workers) in sync. The production bundle matched the public Supabase settings, Auth responded with HTTP 200 and all 97 offline files downloaded. Cloudflare redirects /index.html to /. Cache the root directly and test repeat visits after deployment.
2. Set up custom SMTP for recipients outside the project team. Verify recovery links and account isolation using disposable accounts. Check actual install, airplane-mode relaunch, private photo uploads, conflicts, multiple open tabs and updating after a new deployment on Android and iPhone.
3. Monitor browser storage and Supabase photo usage. Keep original quality for OCR. Optional compression after recognition, unsaved draft recovery, and notifications remain future work. Sync currently requires the app open on a non-editing screen. Backups are private reference ZIPs, not automatic restores.

## Commit guide

| Commit | What changed |
| --- | --- |
| 59cb631 | Recorded the reference evidence, local exclusions and plan. |
| 01ae9c1 | Set up strict React, Vite, Tailwind and pinned packages. |
| 0b942a7 | Added decimal calculations, cumulative totals and exact closing text. |
| 7d15f29 | Added Supabase authentication and versioned data access. |
| d65942c | Built the protected weekly Univer grid. |
| 80ac80a | Staged local OCR models and worker with image preprocessing. |
| 69cdba0 | Added movie switching, recurring values, archiving and restoration. |
| 99b3bb2 | Added camera, upload, review and manual fallback. |
| fc32286 | Added the schema, owner policies, private storage and transactional saves. |
| 2876ca1 | Tested isolation, retries, corrections and restoration in PostgreSQL. |
| 46e51ee | Added verification, pass handling and discrepancy checks. |
| a455765 | Connected the dashboard, records, audit history and Save & Copy. |
| 3d49eb9 | Added SheetJS imports and formatted weekly Excel exports. |
| 550a46f | Added the web manifest, icons, offline notice and Vercel configuration. |
| f5fbb91 | Passed explicit discrepancy acknowledgments and cleaned category names. |
| fea5f69 | Fixed grid focus, rendering and change detection. |
| 8923d91 | Added the Chrome workflow test for phone and desktop. |
| fa7d662 | Added day-five corrections and fractional discount tests. |
| c9a104c | Added the initial handoff and README. |
| df1d30d | Matched both live migration versions and indexed report ownership. |
| 199c3bb | Prevented navigation clicks from being lost during sync. |
| cab666c | Added an opt-in live browser run with save confirmation and reload checks. |
| 64feeaf | Added the two-user API, concurrency and private Storage checks. |
| 1c11836 | Recorded Supabase deployment and disposable QA instructions. |
| 41405b8 | Protected account details and added rate limits and single-use recovery. |
| e7e5a38 | Deployed username authentication and recovery through Supabase. |
| c4d150f | Added the profile, printable codes, login and email-link screens. |
| 0831abb | Exercised both the live accounts and simulated email callbacks. |
| bc80143 | Documented profile and recovery settings. |
| 28aebf5 | Made the movie list Home and separated each movie's actions. |
| b2c4a3a | Detected and parsed distributor ticket tables. |
| a8af72a | Prefilled editable scan results and included free passes in admissions. |
| 7f698c5 | Added three editable pass rows per day, formulas and Excel round trips. |
| b782493 | Protected calculated cells and waited for the grid before allowing corrections. |
| 196c42a | Enforced the same admission calculation in reports and the Supabase save function. |
| 10e96b3 | Verified the supplied photo locally through the closing preview. |
| 6513069 | Documented movie navigation, ticket pricing and printout verification. |
| f73dfb1 | Listed special tickets only on the applicable closing date. |
| 597d6bb | Moved dates beside day labels and simplified special-ticket rows. |
| 74c6238 | Anchored workbook days to the earliest verified report. |
| 56df355 | Refreshed the latest closing and clipboard after backdated saves. |
| 89c5bdd | Explained historical closings and date ordering. |
| 7f1fa6c | Calculated outstanding dates through yesterday in Manila. |
| b5d894b | Guided scan and manual entry for missing days. |
| e1550ed | Documented how to pause and resume missing reports. |
| eed0e06 | Moved the missing-day reminder into a centered dialog. |
| e480dfa | Tested dialog focus, dismissal and resumption. |
| e389b76 | Contained rotated printouts on scan and review screens. |
| c53e439 | Checked preview bounds at all four rotations before OCR. |
| 6f61dcb | Reset the inactivity timer on new OCR progress. |
| bcf2e94 | Tested accurate recognition past the previous deadline and manual fallback after a stall. |
| ebf7369 | Added install guidance, versioned build assets, service worker updates and Pages headers. |
| 7eaaa75 | Added per-account local storage, offline review, replay and conflict recovery. |
| 943f92d | Started offline setup at first visit and restored local records during offline session expiry. |
| 3d0f497 | Added production preview tests for offline workflows and installation help. |
