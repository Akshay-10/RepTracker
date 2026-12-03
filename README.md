# RepForge

RepForge is a single-page gym tracker built with Next.js and Supabase. `/tracking` contains the weekly workout list, set logging, and body-weight history. Older workout and dashboard links open the tracker.

## Local setup

Use Node.js 22 or later for the project and its verification scripts. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in the gitignored `.env` file. Set `SUPABASE_DB_URL` for database migrations and integration tests.

For a new Supabase project, apply [the base schema](./supabase/schema.sql) in the Supabase SQL editor first. Then run the commands below. For an existing project, the migration command installs the new exercise catalog entries, weekly plan function, and weight logging function.

```sh
npm install
npm run db:migrate
npm run dev
```

Open [the local tracker](http://localhost:3000/tracking). Add the local and deployed app origins to Supabase Auth's allowed redirect URLs. Set `NEXT_PUBLIC_APP_URL` to the deployed origin so email confirmation and password reset links return to the correct app. Set `NEXT_PUBLIC_ENABLE_GOOGLE_AUTH=true` if the Google provider is configured in Supabase.

## Tracking

- The default week has push and pull strength and volume sessions, a short light shoulder and core session on Tuesday, one leg day on Saturday, and rest on Sunday. Biceps are trained directly on Monday, Wednesday, and Friday. Chest is trained on Monday and Thursday, and back on Wednesday and Friday. Each training day has one core movement. Swap a compatible exercise from the weekly plan or in a session before completing a set for that exercise.
- Strength sessions put the heavier lifts first. Most exercises use two or three working sets. [ACSM resistance training position stand](https://pmc.ncbi.nlm.nih.gov/articles/PMC12965823/)
- The new plan is used for new accounts and automatically replaces the original untouched template. Accounts with an edited plan can opt in from the workout list. Applying the plan keeps workout-day IDs and logged history.
- Active workouts keep a browser backup and sync changes to Supabase, with kilograms used for stored loads. Finishing returns to the same weekly list. A subsequent workout opens with unchecked sets.
- Weight entries are dated in Asia/Kolkata. Updates on the same date edit that day's row while preserving any notes and other measurements. Backdated entries are placed in order, and weight is displayed in kg or lb.

## Verification

```sh
npm run lint
npm run typecheck
npm test
npm run test:db
npm run build
```

The database checks use rolled-back transactions. For the Playwright suite, start the app against a migrated test Supabase project, install Chromium with `npx playwright install chromium`, and run `npm run test:e2e`. The suite creates and cleans up a QA account. Set `REPFORGE_TEST_URL` to target a different app origin or `REPFORGE_TEST_BROWSER=msedge` to use an installed Edge browser.

## Workout card artwork

[workout-plates.webp](./public/workout-plates.webp) was created with built-in ImageGen and resized for the tracker.

> Photorealistic editorial photograph used as a workout card background in an elegant gym tracking UI. Close, low camera angle on a black Olympic barbell with clean stacked matte-black weight plates at the RIGHT of the frame, resting on a rack in a boutique strength gym. Fine knurling and industrial rubber textures, soft amber light catching the edges of the plates, moody deep chocolate/charcoal shadows. Left third almost pure dark espresso with negative space for legible overlay text. Wide horizontal 3:2 composition, premium sports photography, subtle film grain, realistic equipment. No people, lettering, brands, watermarks, UI, or graphic elements.
