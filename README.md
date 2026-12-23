# defect.tech

The website of Defect Technologies, which rebuilds small-business websites. This one Next.js app holds the public pages, the founders' admin at `/admin`, the student designers' area at `/designer`, the client portal and the routes the build runner and the scheduled jobs call.

## Run it

```bash
npm ci
cp .env.example .env.local
npm run dev
```

The app opens at [http://localhost:3000](http://localhost:3000). `.env.example` explains every setting. Set `SITE_URL=http://localhost:3000` in `.env.local`, so that local email links and redirects do not use the live address. With `DATABASE_URL` empty, the app uses a local database in `.data/`.

To get into the admin without Google, set `AUTH_SECRET`, `ADMIN_EMAILS` and `ADMIN_DEV_SIGN_IN=1`, then choose "Sign in without Google". Mail then goes to a fake outbox.

## Test it

```bash
npm test
npm run lint
npx tsc --noEmit
```

The tests make their own throwaway database, so they need no settings.

## Change the database

Edit `src/server/db/schema.ts`, then write the migration with `npm run db:generate` and commit it with the change.

## Deploy

1. Apply new migrations to the production database first: `DATABASE_URL=... npm run db:migrate`. A production build stops when the database lacks a migration that the code has.
2. Push to `main`.
3. Deploy to production by hand with `vercel deploy --prod`. Vercel does not deploy on a push by itself. One GitHub workflow deploys the pushes of a team member who cannot do this.

Undo a bad deploy: `vercel rollback`. New deploys then stay off the domain until you run `vercel promote <deployment url>` on the fixed one.

## Cron jobs, alerts and backups

Each route under `src/app/api/cron` goes through `cronRoute`, which reports the run to Healthchecks when `HC_PING_KEY` is set. Founders are emailed from the studio inbox, and through Resend when that fails.

The database and photo backups are taken by the private backups repo, which runs `scripts/backup/photos.mts` and `scripts/backup/counts.mts`.
