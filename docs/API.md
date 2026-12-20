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
      "createdAt": "2026-12-20T12:00:00.000Z"
    }
  ],
  "limit": 20,
  "offset": 0
}
```

Only `published` properties are returned. There is currently no property-detail-by-ID endpoint, saved-properties endpoint, or enquiry endpoint.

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

Required fields: `title` (5–120 characters), `description` (20–5000), `listingType`, `propertyType`, positive integer `priceMinor`, positive integer `areaSqft`, and `city` (1–100 characters). `bedrooms` is optional, nullable, and ranges from 0 to 30.

Success `201`: `{ "property": { "id": "507f1f77bcf86cd799439011", "title": "...", "status": "pending_review", "createdAt": "..." } }`.

Errors: `400` invalid property; `401` missing/invalid token; `403` no active subscription or plan listing limit reached.

### Edit and resubmit a property

`PATCH /api/properties/:id`

Requires an active subscription. Only properties owned by the caller in `draft`, `rejected`, or `paused` state can be edited. The request may include any non-empty subset of the create fields. Editing resubmits the property as `pending_review`.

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

There is no checkout, purchase, cancellation, or payment-status endpoint yet. A plan shown by this API cannot be purchased through the API yet.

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

## Ionic client handling

- Keep the API base URL in environment configuration; do not hard-code production URLs in components.
- Attach the bearer token through a shared HTTP interceptor for protected requests.
- On `401`, clear local auth state and return the user to sign-in. On `403`, show the endpoint's message or a role/subscription-specific UI.
- Handle loading, empty, offline, and server-error states separately.
- Never infer that a payment succeeded from a return/deep link; payment verification endpoints do not exist yet.
