# Cinema Checker
Preserve the local workbook and showcase. Never seed their data or commit printouts or credentials.
Keep calculation and report logic in src/domain.ts with matching database checks. Route every input through review and a versioned save. Test changes with npm test and npm run build. Commit each coherent step separately using conventional commits.

## Standard release workflow
For completed Cinema Checker app changes, deploy by default unless the user requests otherwise. Run npm test, npm run build and relevant browser tests. Commit coherent changes separately. Check the live Supabase project and migration history, apply any required compatible migrations before publishing the dependent app, verify them and match local migration filenames to the recorded versions. Push the tested commits to GitHub main to trigger Cloudflare Workers. Verify the new app and offline assets at https://cinema-checker.psalm-dev.workers.dev/ before reporting success. Use simulated data for destructive tests. Never publish a mock build.
