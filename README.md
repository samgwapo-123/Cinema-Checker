# Cinema Checker

Record ticket counts for each movie assignment, verify printouts and copy a daily closing report. Dates default to Asia/Manila. See [financial rules](RULES.md) and [project status](STATUS.md).

## Local setup
1. Use Node 24 and npm. Run `npm ci` in this directory. Installation needs npm registry and [SheetJS CDN](https://docs.sheetjs.com/docs/installation/frameworks/) access.
2. Cinema_Checker already has all three migrations and the checker-auth Edge Function. For a fresh project with email Auth enabled, apply [the migrations](supabase/migrations/) in filename order and deploy [checker-auth](supabase/functions/checker-auth/index.ts) using [its configuration](supabase/config.toml). Keep cinema_private outside the exposed Data API schemas. The Edge Function verifies private requests itself and needs Supabase’s built-in server credentials.
3. Copy .env.example to .env.local. Supply VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY. Only browser-safe publishable credentials belong here. Restart after changes.
4. Run `npm run dev`. Create an account, save the four codes and log in with your username and password. Add your first movie. Home remembers your last assignment on this device.

## Signing in and recovering access

- Registration requires a username, password and recovery email. You can start work immediately. In Settings → My profile, choose Verify Email and open the link in the same browser. Changing the address requires your password and clears verification.
- Use Forgot password to enter a saved code or request a link for a verified address. Resetting your password replaces the entire code list. Keep the new codes private. Settings can issue a replacement list with your current password.
- Supabase Auth stores the checker password behind a random internal alias. The separate email link flow uses PKCE and an isolated contact identity. Only a fresh email proof can bind a contact. The checker's user ID and records stay unchanged. The Auth dashboard may show both identities. The internal alias confirmation does not verify the recovery address.
- Configure the Auth Site URL and allowed redirect URLs for the exact app origins, including http://localhost:5173/ for local use. Supabase’s [default email service](https://supabase.com/docs/guides/auth/auth-smtp) limits recipients to project team addresses. Configure custom SMTP before offering email verification to other checkers. Code recovery works without SMTP.

## Reporting
- Select Manual Entry or Scan Printout. Check the date, today's screenings and every ticket count. Enter zero for a category with no sales. Scans show original and raw local OCR text. Transcribe the figures until a real printout parser is validated.
- Enter pass quantity and price from the printout, including zero when applicable. Indicate if the pass sale is already counted and confirm total tickets. Official gross is a cross-check. Resolve differences before accepting calculated sales.
- Verify to preview. Save & Copy waits for the database, reloads totals and copies closing text. If clipboard access is denied use Copy Report or select the text. Records supports date corrections, history, void and restore. Report headers use current assignment details. Prices and discounts stay with the original record.
- Open Excel shows a seven-day block anchored to the assignment start. Select a date, edit its three green quantity cells or import one TOP GROSS day from .xlsx (5 MB maximum). Review day transfers counts to the same verification screen. Reconcile passes, screens and official figures there. Save before exporting a week. Export includes formulas and styles, with the selected day's quantity cells unlocked. Use a spreadsheet program with recalculation enabled.
- Settings → Refresh records fetches changes from other devices. After a network interruption retry the same report without changes. For version conflicts refresh and reopen the record to reconcile edits. Failed saves can leave an unreferenced private upload because object storage and PostgreSQL are separate.

## Verification and deployment
Run `npm test` for calculations, spreadsheet round trips, image constraints and PostgreSQL tests. Run `npm run e2e` with Chrome on Windows or Playwright Chromium elsewhere. By default the browser test uses a simulated endpoint. Run `npm run build` for strict type checking and production assets.

### Optional live QA

These tests write real data. Use a disposable test project or isolated disposable accounts with a cleanup plan. In ignored .env.qa set QA_A and QA_B to unused usernames starting with qa_ followed by eight random lowercase hexadecimal characters. Supply QA_PASS_A, QA_PASS_B and QA_FILE as three different random UUIDs. The project URL and publishable key come from .env.local.

Run `node --env-file=.env.local --env-file=.env.qa scripts/check-account.mjs` to create B and exercise recovery. Set CINEMA_LIVE=1 for a single `npm run e2e -- --workers=1` invocation to create A and exercise Chrome. Run `node --env-file=.env.local --env-file=.env.qa scripts/check-live.mjs` to check both users, private Storage and transactional saves. The scripts leave fixtures for inspection. Identify the two test UUIDs from checker_accounts, remove the test icon from B's folder in the printouts bucket via Storage, then remove only those two disposable users via Auth. Remove .env.qa when finished. Never put administrative keys in the app.

Deploy the Vite project to Vercel with build command `npm run build`, output directory dist and both environment values. Use HTTPS for the camera, clipboard and installable app. Set the final origin in Supabase Auth. The service worker caches only the offline notice. Saving and loading records require connectivity. Review [Vercel plan restrictions](https://vercel.com/docs/plans/hobby) before commercial use.

Pinned package metadata lists MIT for React, Supabase JS, decimal.js, fflate and the English data package, ISC for Lucide, and Apache-2.0 for Univer presets, RxJS, Tesseract.js and SheetJS CE. This build uses the open-source grid and local Excel conversion. No Univer server or commercial connector is required. OCR assets are staged from installed packages before dev and build. The original workbook and design reference remain local and excluded from deployments.
