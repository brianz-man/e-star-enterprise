# Deployment

This repository deploys the React client to Vercel and the Express API to
Render. The root `render.yaml` defines the API service and runs Prisma
migrations at startup before the API listens. GitHub Actions runs the server
tests and build plus the client lint and build on pushes and pull requests.

## Vercel client

Create a Vercel project for this repository with:

- Root directory: `client`
- Framework preset: Vite
- Build command: `npm run lint && npm run build`
- Output directory: `dist`
- Production environment variable: `VITE_API_URL=https://<render-service>.onrender.com/api/v1`

`client/vercel.json` rewrites client-side routes to the Vite entry point. Set
`VITE_API_URL` to the Render API's public URL, including `/api/v1`.

## Render API

Create a Render Blueprint from the repository root and use `render.yaml`.
It builds from `server`, generates Prisma Client, runs the server tests and
build, applies migrations with `prisma migrate deploy` at startup, starts the
API, and checks `/health`.

The startup migration avoids Render's paid pre-deploy command, but keep this
service at one instance. A migration failure prevents the API from starting,
and deploys are not zero-downtime. Before adding instances, switch to a
pre-deploy migration strategy on a plan that supports it.

Set these Blueprint values when prompted or in the Render service settings:

- `CLIENT_URL`: exact Vercel origin, scheme and hostname only, no trailing slash.
  Add other trusted frontend origins as comma-separated values.
- `API_BASE_URL`: exact public Render origin, no trailing slash. This is used
  for the HTTPS M-Pesa callback URL.
- `DATABASE_URL`: production PostgreSQL connection string reachable by Render.
- Cloudinary credentials: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`,
  `CLOUDINARY_API_SECRET`.
- Daraja credentials: `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`,
  `MPESA_SHORTCODE`, `MPESA_PASSKEY`.

The Blueprint generates distinct JWT secrets and an M-Pesa callback token.
Keep `MPESA_ENV=sandbox` for initial validation. Switch it to `production` only
after live Daraja credentials and the callback URL have been verified.
`COOKIE_SAME_SITE=none` and secure HTTP-only cookies are configured for the
cross-origin Vercel-to-Render setup.

The API refuses to start in production if required credentials are missing or
weak. Keep all secrets in provider settings; never commit `.env` files.

## Deployment order

1. Deploy the Vercel project once to obtain its public origin.
2. Create the Render Blueprint and set `CLIENT_URL`, `API_BASE_URL`, and the
   required database/provider values. The API applies pending Prisma migrations
   during startup before accepting requests.
3. Set Vercel's `VITE_API_URL` to the live Render API URL and redeploy the
   client.
4. Verify `/health` and `/ready`, then test sign-in, refresh cookies, and a
   sandbox M-Pesa callback before enabling live Daraja credentials.

For local development, leave `VITE_API_URL` as `/api/v1` (or copy
`client/.env.example`) so requests use the Vite proxy.
