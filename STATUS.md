# Cinema Checker delivery

## Local verification
- Strict TypeScript and production Vite build. The spreadsheet chunk is about 7 MB before compression, lazy-loaded on Open Excel.
- Node tests cover the exact closing text, rolling corrections, snapshot pricing, rounding, private records, duplicate protection, special tickets, OCR input constraints and Excel formula/style round trips.
- Chrome at 375 px and 1280 px covers authentication, creating a movie, saving and copying, reload, correcting a record and editing the same day through Univer. Supabase requests use an in-memory fixture. PostgreSQL tests use PGlite with simulated Auth and Storage.
- Original local references were read without edits. No sample rows are seeded. The weekly importer recognized 26 populated days in the reference workbook.

## Still to verify
- Obtain a redacted real printout before implementing field mapping and confidence flags. Confirm any advance or fee rules. Current OCR is raw text with manual verification. Test physical camera capture on target phones.
- Apply the migration to the intended Supabase instance, run its advisors, and confirm email links, private uploads, two-account isolation, concurrent saves and cross-device reloads. No hosted project was changed.
- Test the exported file in the intended Excel version. Import transfers ticket counts one day at a time. The app does not recreate arbitrary workbooks, macros or extra sheets.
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
| docs: document setup and verification limits | Added this handoff and the README. |
