# Nila Homes API

A Node.js/Express API with MongoDB Atlas for a real-estate marketplace.

## Requirements

- Node.js 20.19+
- MongoDB Atlas cluster (or a local MongoDB replica set for transactions)

## Run locally

1. Create a MongoDB Atlas cluster, database user, and network access rule.
2. Copy `.env.example` to `.env`; set `MONGODB_URI` to the Atlas connection string and set a random `JWT_SECRET` of at least 32 characters.
3. Run `npm install`, then `npm run dev`. Mongoose creates collections and indexes when the server starts.
4. Add subscription plan documents to the `plans` collection; the API does not invent plan prices or subscription durations.

To bootstrap an admin, set both `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` before starting the API. Startup creates that admin or synchronizes the password of an existing admin with the same email. It refuses to promote a customer/owner account. Remove both variables after bootstrap; public registration only permits `customer` and `owner`. The API uses MongoDB transactions for listing entitlement updates and moderation, so use an Atlas cluster or a MongoDB replica set.

The previous PostgreSQL SQL migration has been removed. This change does not migrate any data from an existing PostgreSQL database.

See [MongoDB Atlas setup](docs/MONGODB-ATLAS.md) for Atlas, local development, and Render connection steps.

## API outline

- `POST /api/auth/register` — create a customer or owner account.
- `POST /api/auth/login` — return a short-lived bearer token.
- `GET /api/properties` — search published properties.
- `GET /api/properties/mine` — list the authenticated owner's properties.
- `POST /api/properties` — create a property; requires an active subscription and submits it for review.
- `PATCH /api/properties/:id` — edit an owner's draft, rejected, or paused property and resubmit it.
- `GET /api/subscriptions/plans` — list active plans.
- `GET /api/subscriptions/mine` — list the owner's subscriptions.
- `GET/POST/PATCH/DELETE /api/admin/plans` — manage plans; deletion is blocked when a subscription references the plan.
- `GET /api/admin/analytics?period=30d` — view platform reports for users, listings, subscriptions, enquiries, and tracked activity.
- `GET /api/admin/properties/pending` — admin review queue.
- `POST /api/admin/properties/:id/review` — publish or reject a pending property.

Use `priceMinor` as a safe integer in the smallest currency unit (paise for INR). Payment checkout and signed payment webhooks are intentionally not implemented until a payment provider is selected. An active subscription must currently be provisioned in the database after payment is verified. Admin MFA, email/phone verification, image uploads, and production observability should be added before public launch.

## Frontend documentation

- [API reference](docs/API.md)
- [User flows](docs/USER-FLOWS.md)
- [Ionic feature requirements](docs/IONIC-FEATURES.md)
- [MongoDB Atlas setup](docs/MONGODB-ATLAS.md)
