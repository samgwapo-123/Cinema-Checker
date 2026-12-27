# Cinema Checker handoff

## Current goal

[Cinema Checker](https://cinema-checker.psalm-dev.workers.dev/) is deployed on Cloudflare Workers from GitHub main. Both public Supabase build variables are configured. Finish recovery-link and physical phone verification.

Start with [AGENTS.md](AGENTS.md). Use [README.md](README.md) for setup and user workflows, [RULES.md](RULES.md) for financial rules and [STATUS.md](STATUS.md) for verification, change history and rollout proposals. When resuming, check Git status and newer commits before relying on this snapshot.

## What works

- The existing modal in `src/main.tsx` asks for missing reports through yesterday in Manila, capped at the movie’s end date. Users can scan, enter manually or resume later. Chrome tests covered dismissal and resuming after reload. Keep this separate from the install prompt.
- Excel orders reports by date. Backdated saves recalculate TA, TDG and TDN for the latest closing. Special ticket counts appear only on the day they occur.
- The rotated preview fix is in `src/Scan.tsx`, `src/Entry.tsx` and `src/style.css`. The in-app camera caps the longest side at 2200 px. Keep uploads intact for review. OCR detects orientation, crops the table and checks folded standard rows against printed totals. Test capture and memory on a real Android device. The reference-photo test checks three viewport sizes and four rotations before scanning. See [local verification](STATUS.md#local-verification) for results and [live checks](STATUS.md#live-supabase-verification) for earlier Supabase coverage.
- Installation UI is in `src/Install.tsx`. The production build generates `dist/sw.js` from `scripts/worker.js`. Only static app assets enter Cache Storage. Account data and pending photo files use IndexedDB in `src/offline.ts`. Keep the server session and version checks on replay.

## What's broken or unknown

- The original slow stage was not captured. The fixed 90-second cutoff could cancel active work. The scanner now stops after 90 seconds without progress. See [test evidence](STATUS.md#local-verification) for the simulated delays. Physical phone performance remains unverified.
- Browser storage can be removed by the device. Unsubmitted drafts are not persisted. Keep pending work on the same private device until synced. Conflicts require checking the private backup before any discard.
- Supabase Auth Site URL and the single allowed redirect match the live app root. Real email delivery and phone installation still need verification. `src/main.tsx` uploads original photos on save, so storage growth needs monitoring.

## Key decisions

- Use Cloudflare Workers with GitHub and Supabase. Installation is optional. See the [rollout checklist](STATUS.md#rollout-planning) and [setup steps](README.md#cloudflare-workers). The mock preview build must never be published.
- Keep calculations in `src/domain.ts` with matching database checks. Preserve review and versioned saves. Keep printouts, credentials and local workbook/showcase files out of Git. Never seed reference data.

## Next 3 tasks

1. Configure custom SMTP with an approved sender and provider credentials in Supabase Auth. Until then, only project team addresses can receive email. Keep recovery codes available.
2. Test the shared link, mobile installation and updates on physical Android and iPhone devices. Confirm the offline-ready indicator before disconnecting and verify the sample ticket counts after a cold launch.
3. Use disposable accounts to verify sync after expiry, cross-device conflicts, private photo upload, account isolation and recovery email delivery. Clean up fixtures before sharing more widely.

For each change, run `npm test`, `npm run build` and relevant browser tests. Commit coherent steps separately using conventional commits. Update the README for user-facing changes, STATUS for test evidence and open risks, and this handoff for the next agent’s priorities.
