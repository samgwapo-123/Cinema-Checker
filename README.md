# Cinema Checker

Cinema Checker is a mobile-first web app for recording ticket counts, verifying printouts and copying daily closing reports. Reporting dates use Asia/Manila. First login and initial download require internet. After setup, a signed-in checker can work offline on that device.

Use this guide for setup and daily work. See [financial rules](RULES.md) for calculations, [project status](STATUS.md) for test evidence and open work, and [agent handoff](HANDOFF.md) for the next three tasks.

## First steps on a phone

1. Open the app in your browser and log in. From Home, choose an active movie or add one with its actual start date.
2. If past reports are missing, a centered pop-up shows the earliest missing date and how many days remain. It covers the start date through yesterday or the movie’s end date, whichever comes first. Choose **Scan Printout** or **Manual Entry**. After saving, the next missing date appears.
3. To work on today’s report instead, choose **Do this later** or press Escape. Reopen the movie to resume. Voided days are missing again. Restore the original in Records or choose **Review replacement for voided report** when entering new figures for that date.
4. Choose **Take Photo** to use the in-app camera or **Upload** for a saved photo. Allow camera access and keep the date, ticket rows and Day Total in focus. You can hold the phone either way. Check the automatic orientation and tap **Rotate photo** if needed, then **Use Photo**. The scanner crops its working copy. Review shows the full photo. If the scanned date differs from the requested one, check the warning and correct the date before saving.
5. A slow scan can continue while it makes progress. If nothing advances for 90 seconds, retry with **Use Photo** or choose **Enter manually with photo**. You can also choose **Stop scanning** at any time.

## Local setup
1. Use Node 24 and npm. Run `npm ci` in this directory. Installation needs npm registry and [SheetJS CDN](https://docs.sheetjs.com/docs/installation/frameworks/) access.
2. The existing Supabase project has a [recorded deployment](STATUS.md#live-supabase-verification). For a fresh project with email Auth enabled, apply [the migrations](supabase/migrations/) in filename order and deploy [checker-auth](supabase/functions/checker-auth/index.ts) using [its configuration](supabase/config.toml). Keep cinema_private outside the exposed Data API schemas. The Edge Function verifies private requests itself and needs Supabase’s built-in server credentials.
3. Copy .env.example to .env.local. Supply VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY. Only browser-safe publishable credentials belong here. Restart after changes.
4. Run `npm run dev`. Create an account, save the four codes and log in with your username and password. Add your first movie. Home lists active and archived movies. Open a movie for its scanner, manual entry, workbook, reports and records.

## Signing in and recovering access

- Registration requires a username, password and recovery email. You can start work immediately. In Settings → My profile, choose Verify Email and open the link in the same browser. Changing the address requires your password and clears verification.
- Use Forgot password to enter a saved code or request a link for a verified address. Resetting your password replaces the entire code list. Keep the new codes private. Settings can issue a replacement list with your current password.
- Supabase Auth stores the checker password behind a random internal alias. The separate email link flow uses PKCE and an isolated contact identity. Only a fresh email proof can bind a contact. The checker's user ID and records stay unchanged. The Auth dashboard may show both identities. The internal alias confirmation does not verify the recovery address.
- Supabase Auth uses https://cinema-checker.psalm-dev.workers.dev/ as its Site URL and exact allowed redirect. For local email tests, allow http://localhost:5173/ on the development project. Supabase’s [default email service](https://supabase.com/docs/guides/auth/auth-smtp) limits recipients to project team addresses. Custom SMTP is disabled. Set it up before offering email verification or password reset by email to other checkers. Code recovery works without SMTP.

## Reporting
- Scan Printout supports a single-day Detailed Distributors Report. OCR runs on the device, groups ticket types across showings, separates passes by price and flags uncertain readings. Review the draft against the photo. Saving a report with a photo uploads the original to private storage. Manual Entry works without a photo.
- Count each person in one ticket row. Only paid tickets count toward TA and appear in closing text. Keep free passes at zero for printout reconciliation. A sale already reflected in another amount can be marked as included, which affects gross only. Resolve differences with the official totals before accepting calculated figures.
- Verify to preview. Save & Copy reloads the saved figures and copies the latest closing for this movie. Adding an earlier day updates TA, TDG and TDN through the latest date. Choose a date in Closing Report to copy its own figures and totals through that date. Only that day's special tickets appear after PWD. If clipboard access is denied use Copy Report or select the text. Records supports date corrections, history, void and restore. Report headers use current assignment details. Prices and discounts stay with the original record.
- Choose Open Excel on a movie or use Records. Connect Google once to create a private workbook with one tab per assignment, including existing movies. For an older managed workbook, reconnect once to prepare the weekly view. The app saves the layout version with the workbook link across devices. Once sync succeeds, tap Open Excel to open the tab directly, even after a reload. Use Records to reconnect if Google authorization expires. A manually pasted link opens a tab without Google API access or synchronization.
- Open Excel launches Google Sheets. Each movie has editable TOP GROSS weeks with live formulas. Enter counts in C and ticket names in B. Confirm screens and prices in Records → Review day from Sheets. The six-column report uses hidden W–Z for synchronization. Sync refreshes earlier formats and hides superseded rows. Manual links remain untouched.
- Records → Excel files exports the same six-column TOP GROSS week and accepts reviewed .xlsx imports (5 MB maximum), including offline. Daily sheet TA includes passes. Weekly TA and closing reports count paid tickets only. Enter quantities in C and extra ticket names in B. Confirm prices during review.
- Deployment requires the Sheets API and a Google OAuth web client with the app origin authorized. Set the public client ID in the single sheet_config row. For automatic updates deploy sheet-sync with the GOOGLE_CLIENT_SECRET Edge Function secret and the Google grant migration. Never expose the secret in Vite or the browser. The function reads the authenticated user's records under row-level security, uses drive.file and stores the refresh credential in Supabase Vault. Unlinking deletes it. Without the server secret the browser offers session-only sync.
- Connect with the account that created the workbook. A shared editor link alone may not grant drive.file access. In Google OAuth testing mode consent can expire after seven days. Reconnect when prompted. Automatic sync runs on a saved online ledger, including after offline reports upload, and catches up on reload. Transient failures retry while the app stays open.
- Settings → Refresh records fetches changes from other devices. After a network interruption retry the same report without changes. For version conflicts refresh and reopen the record to reconcile edits. Failed saves can leave an unreferenced private upload because object storage and PostgreSQL are separate.

## Verification
Run `npm test` for calculations, spreadsheet round trips, image constraints and PostgreSQL tests. Run `npm run e2e` with Chrome on Windows or Playwright Chromium elsewhere. By default the browser test uses a simulated endpoint. Run `npm run build` for strict type checking and production assets.

To run the local reference-photo tests, set `CHECKER_PHOTO` to the image file path before running `npm run e2e -- --workers=1`. Set `CHECKER_FOLDED` to the December 25 folded printout for the second sample. Set `CHECKER_MIXED` to the December 27 screenshot with different ticket groups per screening. Use `npm run e2e -- printout --workers=1` for scanner and camera checks. Keep images outside Git.

### Optional live QA

These tests write real data. Use a disposable test project or isolated disposable accounts with a cleanup plan. In ignored .env.qa set QA_A and QA_B to unused usernames starting with qa_ followed by eight random lowercase hexadecimal characters. Supply QA_PASS_A, QA_PASS_B and QA_FILE as three different random UUIDs. The project URL and publishable key come from .env.local.

Run `node --env-file=.env.local --env-file=.env.qa scripts/check-account.mjs` to create B and exercise recovery. Set CINEMA_LIVE=1 for a single `npm run e2e -- --workers=1` invocation to create A and exercise Chrome. Run `node --env-file=.env.local --env-file=.env.qa scripts/check-live.mjs` to check both users, private Storage and transactional saves. The scripts leave fixtures for inspection. Identify the two test UUIDs from checker_accounts, remove the test icon from B's folder in the printouts bucket via Storage, then remove only those two disposable users via Auth. Remove .env.qa when finished. Never put administrative keys in the app.

## Mobile installation and hosting

### Set up each device

1. Open the HTTPS link in Chrome on Android or Safari on iPhone. Leave the Messenger browser if necessary. On Android use **Install now** when offered or the browser’s Add to Home screen menu. On iPhone use Share → Add to Home Screen → Add. Enable Open as Web App if shown. Installation is optional. Settings can reopen installation help.
2. Open the installed app while online, sign in and wait on Home for **App and scanner available offline** and **All changes synced**. An installed app may have separate storage from the original browser. Use the same app and device for offline work.
3. Use a private, screen-locked device. Downloaded records and pending photos are stored in browser storage without a separate app password or encryption layer. Keep enough free space. Avoid private browsing, uninstalling, or clearing site data while changes are pending. Device storage can be evicted.

### Work offline

- Add movies, scan a printout, enter counts, review, save, copy a closing and export an Excel week. Only **saved** changes go into the queue. An unfinished form is not a saved draft. Cached totals are provisional until the account reconnects.
- Keep the app open on Home after reconnecting. Automatic sync waits for editing to finish. Check the pending count or use Retry sync. Sign in again to the same account if required. Registration, recovery, history and downloading earlier photos require internet.
- If another device changed a record, protect your work using Settings → Download private backup. The ZIP contains private data and photos. Compare against server records before choosing to discard **all** pending changes and reload. Re-enter missing figures manually. The ZIP is for reference and cannot be imported directly.
- Sign out after syncing to remove the local ledger. Updates are offered on Home with no pending changes. Close other tabs first. The [worker](scripts/worker.js) caches only public app assets, including spreadsheet code and OCR files. Account records use separate per-account IndexedDB storage.

### Cloudflare Workers

Open [Cinema Checker](https://cinema-checker.psalm-dev.workers.dev/). Cloudflare Workers builds GitHub branch `main` from the repository root with `npm run build` and publishes the static assets with `npx wrangler deploy`. The build generates `dist/sw.js` and copies [response headers](public/_headers).

Under **Settings → Builds → Production → Variables and secrets**, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` from the existing Supabase project. Vite embeds both public values at build time. Runtime settings alone leave the app on the setup screen. Never set administrative keys. Retry the build after changing either value. If the host changes, update both Supabase Auth Site URL and Redirect URLs. Review [deployment checks](STATUS.md#rollout-planning) before distributing the link.

To test offline behavior locally, run a separate production build with `VITE_SUPABASE_URL=https://cinema.test` and `VITE_SUPABASE_PUBLISHABLE_KEY=mock-key` in the build environment. Set `CINEMA_PREVIEW=1` and optionally `CHECKER_PHOTO` for `npm run e2e -- offline --workers=1`. Do not publish this mock build. Rebuild with the intended environment.

## Dependencies and local references

Pinned package metadata lists MIT for React, Supabase JS, decimal.js, fflate and the English data package, ISC for Lucide, and Apache-2.0 for Tesseract.js and SheetJS CE. Excel conversion runs locally. OCR assets are staged from installed packages before dev and build. The original workbook and design reference remain local and excluded from deployments.
