# Cinema Checker

Record ticket counts for each movie assignment, verify printouts and copy a daily closing report. Dates default to Asia/Manila. See [financial rules](RULES.md) and [project status](STATUS.md).

## Local setup
1. Use Node 24 and npm. Run `npm ci` in this directory. Installation needs npm registry and [SheetJS CDN](https://docs.sheetjs.com/docs/installation/frameworks/) access.
2. In a fresh Supabase project with email/password Auth, run the SQL in [the migration](supabase/migrations/20261226112333_cinema_reporting.sql) once via SQL Editor. Keep cinema_private outside the exposed Data API schemas. The migration creates the private printouts bucket, policies and report transaction. Set the Auth site URL to the app origin. For local testing allow http://localhost:5173.
3. Copy .env.example to .env.local. Supply VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY. Only browser-safe publishable credentials belong here. Restart after changes.
4. Run `npm run dev`. Sign up, confirm email if enabled, then add a movie. Home shows the last assignment selected on this device. Use Movies to switch, edit, archive or restore.

## Reporting
- Select Manual Entry or Scan Printout. Check the date, today's screenings and every ticket count. Enter zero for a category with no sales. Scans show original and raw local OCR text. Transcribe the figures until a real printout parser is validated.
- Enter pass quantity and price from the printout, including zero when applicable. Indicate if the pass sale is already counted and confirm total tickets. Official gross is a cross-check. Resolve differences before accepting calculated sales.
- Verify to preview. Save & Copy waits for the database, reloads totals and copies closing text. If clipboard access is denied use Copy Report or select the text. Records supports date corrections, history, void and restore. Report headers use current assignment details. Prices and discounts stay with the original record.
- Open Excel shows a seven-day block anchored to the assignment start. Select a date, edit its three green quantity cells or import one TOP GROSS day from .xlsx (5 MB maximum). Review day transfers counts to the same verification screen. Reconcile passes, screens and official figures there. Save before exporting a week. Export includes formulas and styles, with the selected day's quantity cells unlocked. Use a spreadsheet program with recalculation enabled.
- Settings → Refresh records fetches changes from other devices. After a network interruption retry the same report without changes. For version conflicts refresh and reopen the record to reconcile edits. Failed saves can leave an unreferenced private upload because object storage and PostgreSQL are separate.

## Verification and deployment
Run `npm test` for calculations, spreadsheet round trips, image constraints and PostgreSQL tests. Run `npm run e2e` with Chrome on Windows or Playwright Chromium elsewhere. Browser tests intercept a test Supabase URL and use synthetic data. Run `npm run build` for strict type checking and production assets.

Deploy the Vite project to Vercel with build command `npm run build`, output directory dist and both environment values. Use HTTPS for the camera, clipboard and installable app. Set the final origin in Supabase Auth. The service worker caches only the offline notice. Saving and loading records require connectivity. Review [Vercel plan restrictions](https://vercel.com/docs/plans/hobby) before commercial use.

Pinned package metadata lists MIT for React, Supabase JS, decimal.js, fflate and the English data package, ISC for Lucide, and Apache-2.0 for Univer presets, RxJS, Tesseract.js and SheetJS CE. This build uses the open-source grid and local Excel conversion. No Univer server or commercial connector is required. OCR assets are staged from installed packages before dev and build. The original workbook and design reference remain local and excluded from deployments.
