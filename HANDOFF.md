# Cinema Checker handoff

## Current goal

Plan free, link-based distribution for nontechnical cinema checkers. The user requested **planning only** for the PWA rollout. No rollout implementation or deployment is in progress. The last application change covered here is `c53e439`. Later documentation commits describe that baseline.

Start with [AGENTS.md](AGENTS.md). Use [README.md](README.md) for setup and user workflows, [RULES.md](RULES.md) for financial rules and [STATUS.md](STATUS.md) for verification, change history and rollout proposals. When resuming, check Git status and newer commits before relying on this snapshot.

## What works

- The existing modal in `src/main.tsx` asks for missing reports through yesterday in Manila, capped at the movie’s end date. Users can scan, enter manually or resume later. Chrome tests covered dismissal and resuming after reload. Keep this separate from any future install prompt.
- Excel orders reports by date. Backdated saves recalculate TA, TDG and TDN for the latest closing. Special ticket counts appear only on the day they occur.
- The rotated preview fix is in `src/Scan.tsx`, `src/Entry.tsx` and `src/style.css`. Preserve the original image passed to OCR. The reference-photo test checks three viewport sizes and four rotations before scanning. See [local verification](STATUS.md#local-verification) for results and [live checks](STATUS.md#live-supabase-verification) for earlier Supabase coverage.
- Code inspection confirmed a standalone manifest, 192/512 icons and production service worker registration. Physical installation remains unverified.

## What's broken or unknown

- The reference-photo browser test hit a 90-second timeout waiting for the review screen in the full suite, then passed in isolation. The cause is open. See [test evidence](STATUS.md#local-verification). Reproduce with the original local photo before changing OCR or timeouts.
- No custom installation prompt or update notification. `public/sw.js` caches only an offline notice. Offline reporting, drafts and sync are unavailable.
- Production hosting, email recovery redirects, real email delivery and phone installation still need verification. `src/main.tsx` uploads original photos on save, so storage growth needs monitoring.

## Key decisions

- Cloudflare Pages with GitHub and the existing Supabase backend is the proposed free option. The older Vercel header configuration remains in the repository. Check the [rollout plan](STATUS.md#rollout-planning) before changing hosting or adding offline storage.
- Recommend optional installation with Android browser support, illustrated iPhone steps and a browser fallback for Messenger links. The user has not settled mandatory versus optional installation.
- Keep calculations in `src/domain.ts` with matching database checks. Preserve review and versioned saves. Keep printouts, credentials and local workbook/showcase files out of Git. Never seed reference data.

## Next 3 tasks

1. Investigate the intermittent scan delay with a simulated backend. Set `CHECKER_PHOTO` to the local reference path, compare `npm run e2e -- --workers=1` with `npm run e2e -- printout` and record timing and scanner messages. Keep the photo outside Git.
2. When rollout resumes, confirm hosting and installation policy with the user. Compare measured asset sizes and storage needs with current host limits. Once approved, add device-specific installation guidance, suppress it in standalone mode and avoid overlapping the missing-report dialog.
3. Once deployment is authorized, configure an HTTPS preview and Supabase redirects. Test installation from shared links, camera access, OCR, clipboard, account recovery and updates with unsaved work on real Android and iPhone devices.

For each change, run `npm test`, `npm run build` and relevant browser tests. Commit coherent steps separately using conventional commits. Update the README for user-facing changes, STATUS for test evidence and open risks, and this handoff for the next agent’s priorities.
