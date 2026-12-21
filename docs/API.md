# Nila Homes API Reference

This document describes the backend as currently implemented. It is intended for the Ionic frontend and does not describe planned endpoints as if they already exist.

## Base URL and conventions

For local development, the API base URL is `http://localhost:3000`. Deployments should provide their own HTTPS base URL.

- Request and response bodies use JSON.
- Protected routes require `Authorization: Bearer <accessToken>`.
- Registration and login return a JWT. Its default lifetime is one hour (`JWT_EXPIRES_IN` can change this).
- Validation errors return `400`; most error bodies have `{ "error": "..." }`. Some validation responses also have a `details` array.
- Resource IDs are MongoDB ObjectId strings (24 hexadecimal characters).
- `priceMinor` is returned as a JSON number and must remain within JavaScript's safe integer range.
- `priceMinor` is in the smallest currency unit; for INR this means paise.
- Set all three `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` environment variables to enable owner image uploads. Image files are sent to the API and uploaded to Cloudinary server-side; never expose the Cloudinary API secret in the client.
- Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` to enable paid subscriptions. The key ID is returned to the owner client for Razorpay Checkout; the secret stays server-side.
- CORS allows configured origins from `CORS_ORIGINS`. In non-production environments, localhost HTTP/HTTPS origins are also allowed for local testing. Capacitor and Ionic origins should be listed explicitly.
- Requests using bearer tokens do not require cookie credentials. The API does not enable cross-origin cookies.

## Authentication

### Register

`POST /api/auth/register`

Request:

```json
{
  "email": "owner@example.com",
  "password": "a-long-password",
  "role": "owner"
}
```

`role` is optional and defaults to `customer`. Public registration accepts only `customer` or `owner`; an admin account must be provisioned by an operator.

Success `201`:

```json
{
  "user": {
    "id": "507f1f77bcf86cd799439011",
    "email": "owner@example.com",
    "role": "owner"
  },
  "accessToken": "jwt",
  "tokenType": "Bearer"
}
```

Password must be at least 12 characters and no more than 72 UTF-8 bytes.

Errors: `400` invalid input; `409` email already registered.

### Login

`POST /api/auth/login`

Request:

```json
{
  "email": "owner@example.com",
  "password": "a-long-password"
}
```

Success response has the same shape as registration. Invalid credentials or a suspended account return `401`.

### Sign out

There is no sign-out endpoint or refresh-token endpoint. The Ionic app should clear its locally stored token on sign out. A token remains usable until it expires unless the account is suspended.

## Public property search

### Search published properties

`GET /api/properties`

Optional query parameters:

| Parameter | Values | Default |
|---|---|---:|
| `city` | Partial city name, case-insensitive | — |
| `listingType` | `sale`, `rent` | — |
| `propertyType` | `apartment`, `house`, `land`, `commercial`, `other` | — |
| `limit` | Integer 1–100 | 20 |
| `offset` | Integer >= 0 | 0 |

Example: `GET /api/properties?city=Pune&listingType=sale&limit=20&offset=0`

Success `200`:

```json
{
  "properties": [
    {
      "id": "507f1f77bcf86cd799439013",
      "title": "Two-bedroom apartment",
      "description": "Property description with at least twenty characters.",
      "listingType": "sale",
      "propertyType": "apartment",
      "priceMinor": 850000000,
      "areaSqft": 1100,
      "bedrooms": 2,
      "city": "Pune",
      "images": [
        "https://res.cloudinary.com/example/image/upload/v1/nila-homes/properties/front.jpg"
      ],
      "createdAt": "2026-12-20T12:00:00.000Z"
    }
  ],
  "limit": 20,
  "offset": 0
}
```

Only `published` properties are returned. Each search request is counted in daily aggregate analytics.

### Get a property

`GET /api/properties/:id`

Returns `{ "property": { ... } }` for a published property, or `404` if it is not public. Each successful request increments that property's daily view count. These are request counts, not unique visitors.

### Send an enquiry

`POST /api/properties/:id/inquiries`

Requires a customer bearer token.

```json
{
  "message": "Is this property available for a visit?"
}
```

Success `201`: `{ "inquiry": { "id": "507f1f77bcf86cd799439011", "propertyId": "507f1f77bcf86cd799439012", "createdAt": "..." } }`.

The enquiry is stored for reporting. Customer/owner enquiry inbox endpoints are not implemented yet.

## Owner properties

All owner routes require a bearer token for an active account with role `owner`.

### List my properties

`GET /api/properties/mine`

Success `200`: `{ "properties": [ ... ] }`, including each property's `status`, `createdAt`, and `updatedAt`.

### Create a property

`POST /api/properties`

Requires an active subscription and remaining listing capacity. New properties are created as `pending_review`; they are not public until an admin publishes them.

Request:

```json
{
  "title": "Two-bedroom apartment",
  "description": "Well-maintained apartment near public transport.",
  "listingType": "sale",
  "propertyType": "apartment",
  "priceMinor": 850000000,
  "areaSqft": 1100,
  "bedrooms": 2,
  "city": "Pune"
}
```

Required fields: `title` (5–120 characters), `description` (20–5000), `listingType`, `propertyType`, positive integer `priceMinor`, positive integer `areaSqft`, and `city` (1–100 characters). `bedrooms` is optional, nullable, and ranges from 0 to 30. Upload up to 3 files using repeated multipart form fields named `images` (JPEG, PNG, WebP, or GIF; maximum 5 MB each). Text fields use the same names as the JSON request; numeric values may be sent as strings in multipart requests. The API uploads files to Cloudinary and returns their secure URLs in the property response. If Cloudinary is not configured, image uploads return `503`.

Success `201`: `{ "property": { "id": "507f1f77bcf86cd799439011", "title": "...", "status": "pending_review", "createdAt": "..." } }`.

Errors: `400` invalid property; `401` missing/invalid token; `403` no active subscription or plan listing limit reached.

### Edit and resubmit a property

`PATCH /api/properties/:id`

Requires an active subscription. Only properties owned by the caller in `draft`, `rejected`, or `paused` state can be edited. The request may include any non-empty subset of the create fields. Editing resubmits the property as `pending_review`.

New `images` multipart files are appended to the listing's existing images. The total may not exceed 3. Existing images cannot currently be removed through this endpoint.

Success `200`: `{ "property": { "id": "507f1f77bcf86cd799439011", "title": "...", "status": "pending_review", "updatedAt": "..." } }`.

Errors: `400` invalid ID/body; `401` missing/invalid token; `403` no active subscription or plan listing limit reached; `404` no editable property found.

## Subscription information

### List active plans

`GET /api/subscriptions/plans`

Success `200`:

```json
{
  "plans": [
    {
      "id": "507f1f77bcf86cd799439012",
      "name": "Example plan",
      "priceMinor": 49900,
      "currency": "INR",
      "durationDays": 30,
      "maxActiveListings": 5
    }
  ]
}
```

Plans are configured in the database; no default pricing is included.

### List my subscriptions

`GET /api/subscriptions/mine`

Requires an owner token. Success `200`: `{ "subscriptions": [ ... ] }` with at most the owner's latest 10 subscriptions.

### Subscribe or upgrade

`POST /api/subscriptions/:planId/subscribe`

Requires an owner bearer token. A free plan (`priceMinor: 0`) is activated immediately. For paid plans, the API creates a Razorpay order and a pending subscription, returning the `subscription.id` and Razorpay checkout `keyId`, `orderId`, `amount`, and `currency`. An active subscription can only be upgraded to a plan with a higher `priceMinor`; the existing subscription remains active until the new payment is verified.

After Razorpay Checkout succeeds, verify the returned values:

`POST /api/subscriptions/verify-payment`

```json
{
  "subscriptionId": "507f1f77bcf86cd799439011",
  "razorpay_order_id": "order_example",
  "razorpay_payment_id": "pay_example",
  "razorpay_signature": "64-character-razorpay-checkout-signature"
}
```

The API validates the Checkout signature and fetches the payment from Razorpay to ensure it is captured for the expected amount and currency. Only then is the new subscription activated and the previous active subscription cancelled. Paid plan purchase and verification return `503` until both Razorpay credentials are configured. A payment must be captured in Razorpay; client-side success alone does not activate a plan.

## Super-admin property moderation

Admin routes require a bearer token for an account whose database role is `admin`. Public registration cannot create admins.

### List pending properties

`GET /api/admin/properties/pending`

Success `200`: `{ "properties": [ ... ] }`, up to the oldest 100 pending properties, including owner ID/email and listing details.

### Review a property

`POST /api/admin/properties/:id/review`

Request:

```json
{
  "decision": "publish",
  "note": "Details reviewed"
}
```

`decision` must be `publish` or `reject`; `note` is optional and up to 1000 characters.

Success `200`: `{ "propertyId": "507f1f77bcf86cd799439011", "status": "published" }` or `rejected`. Each successful decision is recorded in the admin audit log.

Errors: `400` invalid request; `401` missing/invalid token; `403` not an admin; `404` property is not pending or does not exist.

## Super-admin plan management

All routes below require an admin bearer token.

### List all plans

`GET /api/admin/plans`

Returns active and inactive plans.

### Create a plan

`POST /api/admin/plans`

```json
{
  "name": "Starter",
  "priceMinor": 49900,
  "currency": "INR",
  "durationDays": 30,
  "maxActiveListings": 3,
  "active": true
}
```

`currency` defaults to `INR`; `active` defaults to `true`. `priceMinor` is a non-negative safe integer.

### Update a plan

`PATCH /api/admin/plans/:id`

Send a non-empty subset of the create fields. Set `active` to `false` to retire a plan while preserving its subscription history.

### Delete an unused plan

`DELETE /api/admin/plans/:id`

Hard deletion succeeds only if no subscription references the plan. Referenced plans return `409`; deactivate them with `PATCH` instead. Create, update, and delete actions are written to the admin audit log.

## Super-admin subscription management

All subscription management routes require an admin bearer token.

- `GET /api/admin/subscriptions?status=active&page=1&limit=20` lists subscriptions with owner and plan details. `status` is optional; `limit` is 1–100.
- `GET /api/admin/subscriptions/:id` returns a subscription with owner and plan details.
- `POST /api/admin/subscriptions` assigns a plan directly to an owner. Provide `userId`, `planId`, and optionally `status`, `startsAt`, and `endsAt`. Status defaults to `active`; active subscriptions default to the plan's duration. Creating an active assignment cancels the owner's other active subscriptions.
- `PATCH /api/admin/subscriptions/:id` updates `planId`, `status`, `startsAt`, and/or `endsAt`. Only active plans can be activated.
- `DELETE /api/admin/subscriptions/:id` cancels the subscription while preserving its payment and audit history.

All admin subscription changes are recorded in the admin audit log. Admin-created active assignments can be used after payment has been independently verified.

## Super-admin analytics

`GET /api/admin/analytics?period=30d`

Requires an admin bearer token. `period` can be `7d`, `30d` (default), or `90d`. This single response contains sections suitable for separate dashboard tabs:

- `users`: all-time total and account-status counts, plus sign-ups by UTC day for the selected period.
- `listings`: all-time total and status/listing-type/property-type breakdowns, top 20 cities, plus new listings by day.
- `subscriptions`: all-time total/status/plan breakdowns, plus new subscriptions by day.
- `enquiries`: all-time total and new enquiries by day.
- `activity`: search request counts, property-view request counts, daily activity, and the 10 most-viewed properties for the selected period.
- `revenue`: reports `available: false` until verified payment reporting is implemented.

Totals and category breakdowns are all-time; the `*ByDay` charts and activity counts use the selected period. Search and view counts are request counts, not unique users, and may include repeated visits or automated traffic. Revenue is intentionally not estimated from plan prices or subscription counts.

Response shape:

```json
{
  "period": "30d",
  "generatedAt": "2026-12-20T12:00:00.000Z",
  "users": {
    "total": 25,
    "byStatus": [{ "key": "active", "count": 24 }],
    "signupsByDay": [{ "date": "2026-12-20", "count": 2 }]
  },
  "listings": {
    "total": 12,
    "byStatus": [{ "key": "published", "count": 8 }],
    "byListingType": [{ "key": "sale", "count": 7 }],
    "byPropertyType": [{ "key": "apartment", "count": 6 }],
    "byCity": [{ "key": "Pune", "count": 5 }],
    "newByDay": [{ "date": "2026-12-20", "count": 1 }]
  },
  "subscriptions": {
    "total": 4,
    "byStatus": [{ "key": "active", "count": 2 }],
    "byPlan": [{ "planId": "507f1f77bcf86cd799439012", "planName": "Starter", "count": 3 }],
    "newByDay": [{ "date": "2026-12-20", "count": 1 }]
  },
  "enquiries": {
    "total": 3,
    "newByDay": [{ "date": "2026-12-20", "count": 1 }]
  },
  "activity": {
    "searches": { "periodTotal": 20, "byDay": [{ "date": "2026-12-20", "count": 4 }] },
    "propertyViews": {
      "periodTotal": 35,
      "byDay": [{ "date": "2026-12-20", "count": 7 }],
      "topProperties": [{ "propertyId": "507f1f77bcf86cd799439011", "title": "Example home", "city": "Pune", "views": 10 }]
    }
  },
  "revenue": {
    "available": false,
    "reason": "Verified payment reporting is not implemented."
  }
}
```

## Ionic client handling

- Keep the API base URL in environment configuration; do not hard-code production URLs in components.
- Attach the bearer token through a shared HTTP interceptor for protected requests.
- On `401`, clear local auth state and return the user to sign-in. On `403`, show the endpoint's message or a role/subscription-specific UI.
- Handle loading, empty, offline, and server-error states separately.
- Never infer that a payment succeeded from a return/deep link; use `POST /api/subscriptions/verify-payment` to verify the captured Razorpay payment.
