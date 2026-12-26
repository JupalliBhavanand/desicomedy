# Desi Comedy Live

This build accepts live Stripe payments only. It never seeds shows, creates sample tickets or imports local bookings. The public pages remain available when configuration fails. Calendar, requests and admin sign-in are checked independently of checkout.

## Launch

1. Use an always-on Node service with Node 22.20 or newer, or the included Dockerfile. Use one persistent process for live sales because email challenges and the retry worker rely on process memory. Admin sessions use signed cookies. Set up HTTPS and forward the original Host header. Do not expose the raw Node port publicly. If using a reverse proxy set TRUSTED_PROXY_IP to its exact socket address and configure it to overwrite X-Real-IP with the client IP. Otherwise all visitors behind the proxy share rate limits.
2. Back up Supabase before applying SQL. On a fresh project run supabase/schema.sql once. On an existing project with released, info, event_calendar and event_requests already present, run only supabase/ticketing.sql to update the ticket functions. Do not rerun the fresh schema. Confirm the dcl-event-images public bucket exists for JPEG posters.
3. Set the variables listed in .env.example as private hosting environment variables. Never publish .env or expose server keys in the browser. SITE_URL must be the exact public HTTPS origin with no trailing slash. SUPABASE_URL must be the hosted project origin and SUPABASE_SECRET must be a server secret or service-role key. Set ADMIN_EMAIL and a unique ADMIN_PASSWORD of at least 8 characters including an uppercase letter, a number and a special symbol. NOTIFY_EMAIL optionally overrides where sale notices go.
4. In the live Stripe account, enable charges. Set STRIPE_SECRET to a live key with account read, webhook endpoint read and Checkout Session read/write access. Register a live webhook at SITE_URL/api/stripe/webhook for checkout.session.completed and checkout.session.expired. Use that endpoint's own signing secret for STRIPE_WEBHOOK_SECRET. The startup check cannot compare the secret to Stripe's copy. Confirm it in Stripe before releasing seats.
5. Verify the sender domain in Resend. Use a plain sender address in FROM_EMAIL and a RESEND_KEY that can list verified domains and send mail. Startup checks domain status without sending any email.
6. Run npm ci --omit=dev and npm run check in the hosting environment. Resolve all errors, then run npm start. Restart after any settings change. The /readyz endpoint reports startup readiness and returns 503 when sales are disabled. Monitor the process, payment failures, webhook deliveries and pending email. Keep the worker running to reconcile holds and retry mail. Local npm run dev always disables transactions.
7. Open /admin on the HTTPS site. Publish only confirmed events. Enter start times in the browser's displayed time zone. Add the venue, price in USD, capacity, poster and released quantity. Zero released seats displays a coming-soon listing. Sales close 35 minutes before the show.

## Existing events and orders

Only events published by this build with info.production set to true appear in the calendar. Older records stay in Supabase. Before marking any existing event as production, verify every active order belongs to a genuine live Stripe transaction in the same account and check the released quantity. Do not recreate an event with outstanding sales. Review older sales before cutover. Private event and open mic requests use the connected project's event_requests table.

## Operations

Email confirmation precedes reservation. The database locks the show during reservation and allows one active order per verified email per show. This cannot prevent the same person using multiple addresses. The server fetches Stripe status and checks the live session, amount, currency, email and order before settlement. A return URL alone cannot issue a ticket. Each code admits once for its show. Reconciliation runs every 15 seconds and holds last about 34 minutes. Refunds and disputes require manual review and ticket invalidation in the database before admitting guests. No automatic refund workflow is included.

Check the first genuine order against Stripe, the admin bookings list and Resend delivery logs. Startup checks do not prove payment or inbox delivery. The /readyz response is a startup snapshot, not continuous monitoring.
