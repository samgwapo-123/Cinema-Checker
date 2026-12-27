# Cinema Checker handoff

## Current goal

Finish the Cloudflare Pages rollout of the installable, offline-capable app. Implementation and simulated production-preview checks are complete through `3d0f497`. No verified public URL is recorded here. The existing Supabase project remains the backend.

Start with [AGENTS.md](AGENTS.md). Use [README.md](README.md) for setup and user workflows, [RULES.md](RULES.md) for financial rules and [STATUS.md](STATUS.md) for verification, change history and rollout proposals. When resuming, check Git status and newer commits before relying on this snapshot.

## What works

- The existing modal in `src/main.tsx` asks for missing reports through yesterday in Manila, capped at the movie’s end date. Users can scan, enter manually or resume later. Chrome tests covered dismissal and resuming after reload. Keep this separate from the install prompt.
- Excel orders reports by date. Backdated saves recalculate TA, TDG and TDN for the latest closing. Special ticket counts appear only on the day they occur.
- The rotated preview fix is in `src/Scan.tsx`, `src/Entry.tsx` and `src/style.css`. Preserve the original image passed to OCR. The reference-photo test checks three viewport sizes and four rotations before scanning. See [local verification](STATUS.md#local-verification) for results and [live checks](STATUS.md#live-supabase-verification) for earlier Supabase coverage.
- Installation UI is in `src/Install.tsx`. The production build generates `dist/sw.js` from `scripts/worker.js`. Only static app assets enter Cache Storage. Account data and pending photo files use IndexedDB in `src/offline.ts`. Keep the server session and version checks on replay.

## What's broken or unknown

- The original slow stage was not captured. The fixed 90-second cutoff could cancel active work. The scanner now stops after 90 seconds without progress. See [test evidence](STATUS.md#local-verification) for the simulated delays. Physical phone performance remains unverified.
- Browser storage can be removed by the device. Unsubmitted drafts are not persisted. Keep pending work on the same private device until synced. Conflicts require checking the private backup before any discard.
- Production hosting, email recovery redirects, real email delivery and phone installation still need verification. `src/main.tsx` uploads original photos on save, so storage growth needs monitoring.

## Key decisions

- Use Cloudflare Pages with GitHub and Supabase. Installation is optional. See the [rollout checklist](STATUS.md#rollout-planning) and [setup steps](README.md#cloudflare-pages). The mock preview build must never be published.
- Keep calculations in `src/domain.ts` with matching database checks. Preserve review and versioned saves. Keep printouts, credentials and local workbook/showcase files out of Git. Never seed reference data.

## Next 3 tasks

1. Verify the Cloudflare GitHub connection, build from main and confirm the public HTTPS URL. Configure Supabase Auth site and redirect URLs for that origin.
2. Test the shared link, mobile installation and updates on physical Android and iPhone devices. Confirm the offline-ready indicator before disconnecting and verify the sample ticket counts after a cold launch.
3. Use disposable accounts to verify sync after expiry, cross-device conflicts, private photo upload, account isolation and recovery email delivery. Clean up fixtures before sharing more widely.

For each change, run `npm test`, `npm run build` and relevant browser tests. Commit coherent steps separately using conventional commits. Update the README for user-facing changes, STATUS for test evidence and open risks, and this handoff for the next agent’s priorities.
