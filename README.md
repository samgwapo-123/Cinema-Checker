# Cinema Checker

Record ticket counts for each movie assignment, verify printouts and copy a daily closing report. Dates default to Asia/Manila. See [financial rules](RULES.md) and [project status](STATUS.md).

## Local setup
1. Use Node 24 and npm. Run `npm ci` in this directory. Installation needs npm registry and [SheetJS CDN](https://docs.sheetjs.com/docs/installation/frameworks/) access.
2. Cinema_Checker already has all four migrations and the checker-auth Edge Function. For a fresh project with email Auth enabled, apply [the migrations](supabase/migrations/) in filename order and deploy [checker-auth](supabase/functions/checker-auth/index.ts) using [its configuration](supabase/config.toml). Keep cinema_private outside the exposed Data API schemas. The Edge Function verifies private requests itself and needs Supabase’s built-in server credentials.
3. Copy .env.example to .env.local. Supply VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY. Only browser-safe publishable credentials belong here. Restart after changes.
4. Run `npm run dev`. Create an account, save the four codes and log in with your username and password. Add your first movie. Home lists active and archived movies. Open a movie for its scanner, manual entry, workbook, reports and records.

## Signing in and recovering access

- Registration requires a username, password and recovery email. You can start work immediately. In Settings → My profile, choose Verify Email and open the link in the same browser. Changing the address requires your password and clears verification.
- Use Forgot password to enter a saved code or request a link for a verified address. Resetting your password replaces the entire code list. Keep the new codes private. Settings can issue a replacement list with your current password.
- Supabase Auth stores the checker password behind a random internal alias. The separate email link flow uses PKCE and an isolated contact identity. Only a fresh email proof can bind a contact. The checker's user ID and records stay unchanged. The Auth dashboard may show both identities. The internal alias confirmation does not verify the recovery address.
- Configure the Auth Site URL and allowed redirect URLs for the exact app origins, including http://localhost:5173/ for local use. Supabase’s [default email service](https://supabase.com/docs/guides/auth/auth-smtp) limits recipients to project team addresses. Configure custom SMTP before offering email verification to other checkers. Code recovery works without SMTP.

## Reporting
- Choose Scan Printout for a single-day Detailed Distributors Report. Include the ticket table and Day Total. Rotate until upright. The scanner groups ticket types across showings, separates passes by price and flags uncertain readings. Check the draft against the photo. Manual Entry works without a photo.
- Count each person in one ticket row. Every quantity counts toward admissions. Free passes have a zero price. A sale already reflected in another amount can be marked as included, which affects gross only. Resolve differences with the official totals before accepting calculated figures.
- For a movie that started before today, enter missing reports in date order through yesterday in Manila or the movie’s end date, whichever is earlier. Choose Scan Printout or Manual Entry for each day. Check the date if a photo differs from the prompt. Use Do this later to work on today’s report, then reopen the movie to resume. Restore voided dates in Records.
- Verify to preview. Save & Copy reloads the saved figures and copies the latest closing for this movie. Adding an earlier day updates TA, TDG and TDN through the latest date. Choose a date in Closing Report to copy its own figures and totals through that date. Only that day's special tickets appear after PWD. If clipboard access is denied use Copy Report or select the text. Records supports date corrections, history, void and restore. Report headers use current assignment details. Prices and discounts stay with the original record.
- Open Excel shows seven calendar days at a time. Day 1 is the earliest verified date once you have saved a report. An earlier printout shifts later dates and their tickets together. Select the date to edit, then change the green cells. Below PWD are three rows for unit price (A), name (B) and quantity (C). A blank unit price counts as free. Use Review day to mark sales that were already counted. Additional categories after the first three are listed below the weekly summary and editable on Review day.
- Save corrections through Review day. Export week unlocks the ticket inputs on all seven days and protects formulas. Import Excel reads one day at a time from a TOP GROSS .xlsx up to 5 MB. Extra tickets transfer in the new layout. Reconcile legacy passes, screens and official figures on review. Use a spreadsheet program with recalculation enabled.
- Settings → Refresh records fetches changes from other devices. After a network interruption retry the same report without changes. For version conflicts refresh and reopen the record to reconcile edits. Failed saves can leave an unreferenced private upload because object storage and PostgreSQL are separate.

## Verification and deployment
Run `npm test` for calculations, spreadsheet round trips, image constraints and PostgreSQL tests. Run `npm run e2e` with Chrome on Windows or Playwright Chromium elsewhere. By default the browser test uses a simulated endpoint. Run `npm run build` for strict type checking and production assets.

To run the local reference-photo test, set CHECKER_PHOTO to the image file path before running the simulated browser suite. Keep images outside Git.

### Optional live QA

These tests write real data. Use a disposable test project or isolated disposable accounts with a cleanup plan. In ignored .env.qa set QA_A and QA_B to unused usernames starting with qa_ followed by eight random lowercase hexadecimal characters. Supply QA_PASS_A, QA_PASS_B and QA_FILE as three different random UUIDs. The project URL and publishable key come from .env.local.

Run `node --env-file=.env.local --env-file=.env.qa scripts/check-account.mjs` to create B and exercise recovery. Set CINEMA_LIVE=1 for a single `npm run e2e -- --workers=1` invocation to create A and exercise Chrome. Run `node --env-file=.env.local --env-file=.env.qa scripts/check-live.mjs` to check both users, private Storage and transactional saves. The scripts leave fixtures for inspection. Identify the two test UUIDs from checker_accounts, remove the test icon from B's folder in the printouts bucket via Storage, then remove only those two disposable users via Auth. Remove .env.qa when finished. Never put administrative keys in the app.

Deploy the Vite project to Vercel with build command `npm run build`, output directory dist and both environment values. Use HTTPS for the camera, clipboard and installable app. Set the final origin in Supabase Auth. The service worker caches only the offline notice. Saving and loading records require connectivity. Review [Vercel plan restrictions](https://vercel.com/docs/plans/hobby) before commercial use.

Pinned package metadata lists MIT for React, Supabase JS, decimal.js, fflate and the English data package, ISC for Lucide, and Apache-2.0 for Univer presets, RxJS, Tesseract.js and SheetJS CE. This build uses the open-source grid and local Excel conversion. No Univer server or commercial connector is required. OCR assets are staged from installed packages before dev and build. The original workbook and design reference remain local and excluded from deployments.
