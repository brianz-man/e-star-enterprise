# Deployment URLs

The client uses `/api/v1` by default, which works with the local Vite proxy. Set
`VITE_API_URL` in the Vercel project before building the client to point it at
the Render API:

```text
VITE_API_URL=https://<your-render-service>.onrender.com/api/v1
```

In the Render service, set:

```text
NODE_ENV=production
CLIENT_URL=https://<your-vercel-domain>.vercel.app
API_BASE_URL=https://<your-render-service>.onrender.com
COOKIE_SAME_SITE=none
```

Use the exact public origins (scheme and hostname, no trailing slash) in
`CLIENT_URL`; include additional trusted frontend domains as comma-separated
origins. `API_BASE_URL` is used to form the M-Pesa callback URL, which must be
reachable over HTTPS at
`/api/v1/payments/mpesa/callback`.

The production refresh cookie is secure and HTTP-only. `COOKIE_SAME_SITE=none`
is needed when the browser calls the Render API directly from a Vercel domain.
Keep `CLIENT_URL` restricted to trusted frontend origins. For local
development, leave `VITE_API_URL` as `/api/v1` (or copy `client/.env.example`)
so requests use the Vite proxy.

Set secrets, database URLs, and payment-provider credentials in the hosting
providers' environment-variable settings; do not commit `.env` files.
