# Cinema Checker delivery

## Local verification
- Strict TypeScript and production Vite build. The spreadsheet chunk is about 7 MB before compression, lazy-loaded on Open Excel.
- Node tests cover the exact closing text, rolling corrections, snapshot pricing, rounding, private records, duplicate protection, special tickets, OCR input constraints and Excel formula/style round trips.
- Chrome at 375 px and 1280 px covers authentication, creating a movie, saving and copying, reload, correcting a record and editing the same day through Univer. Supabase requests use an in-memory fixture. PostgreSQL tests use PGlite with simulated Auth and Storage.
- Original local references were read without edits. No sample rows are seeded. The weekly importer recognized 26 populated days in the reference workbook.

## Live Supabase verification

Cinema_Checker has four migrations and the checker-auth Edge Function deployed. The local app uses the project's publishable key from ignored .env.local. Live Chrome tests passed registration without email verification, password reset by code, login, replacing codes, signing out and the reporting workflow through the reload after a spreadsheet correction. Two disposable users tested private images, denied access, duplicate and stale saves, financial validation, independent assignments, historical pricing, audit history and void/restore.

Cleanup checks found zero QA accounts, assignments, images or temporary policies. All eight public application tables have RLS. The security advisor flags the two server-only tables with no client policies. This intentionally denies browser reads and writes. Health checks were clear. Performance reported two unused indexes.

## Still to verify
- Test camera capture on target phones and additional formats. The supplied sideways Detailed Distributors Report passed local upload, OCR, field review and closing preview with a simulated API. New layouts and advance or fee rules need more examples.
- Verify real email delivery, redirect configuration and physical cross-device use. Email verification and reset callbacks passed with simulated email links. No test mail was sent.
- Test the exported file in the intended Excel version. Import transfers ticket counts and supported pass rows one day at a time. The app does not recreate arbitrary workbooks, macros or extra sheets.
- Verify HTTPS installation and clipboard access on the intended Vercel deployment. The offline screen cannot submit reports.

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
| 550a46f | Added PWA installation, offline notice and Vercel configuration. |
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
