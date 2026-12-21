# Frontend User Flows

This describes current backend-supported flows and calls out where product behavior still needs backend work. In the Ionic app, customer and owner experiences can share authentication; admin should be a separate, restricted interface.

## 1. Browse as a visitor or customer

1. Open the home/search page without signing in.
2. Search with optional city, sale/rent, and property-type filters.
3. Load results from `GET /api/properties` using `limit` and `offset`.
4. Show property cards with price, city, area, type, and bedrooms.
5. Show a clear empty state if no published properties match.

Open a property's detail page with `GET /api/properties/:id`; successful detail requests are counted as views. Customers can send an enquiry with `POST /api/properties/:id/inquiries`. Saved properties and an owner enquiry inbox are not available yet.

## 2. Register and sign in

1. Ask the user to choose customer or property-owner registration.
2. Validate email and password in the app for immediate feedback; the server remains authoritative.
3. Call `POST /api/auth/register` or `POST /api/auth/login`.
4. Store `accessToken` using a secure storage mechanism appropriate to the target (native Ionic app vs. browser).
5. Keep the returned user ID, email, and role in in-memory app state.
6. Route customers to browsing; route owners to their owner dashboard.

If the API returns `409` during registration, explain that the email is already in use. For `401` at login, show a generic invalid-credentials message. The backend does not currently provide email/phone verification, password reset, refresh tokens, or server-side logout.

## 3. Owner posts a listing

1. Owner opens “My properties”; load `GET /api/properties/mine`.
2. Owner selects “Post a property” and completes the listing form.
3. Load available plans with `GET /api/subscriptions/plans` and current subscription history with `GET /api/subscriptions/mine`.
4. Subscribe or upgrade using `POST /api/subscriptions/:planId/subscribe`. Complete Razorpay Checkout for paid plans and submit its response to `POST /api/subscriptions/verify-payment`; the API only activates the plan after verifying the captured payment with Razorpay.
5. Submit the listing to `POST /api/properties`. Send up to three `images` multipart files; the API uploads them to Cloudinary and includes their URLs in the property response.
6. On `201`, show “Submitted for review” and the `pending_review` status.
7. On `403`, explain that an active subscription or additional listing capacity is required.
8. Refresh “My properties” to display review status.

Paid plan checkout requires `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`. Free plans activate immediately. Admins can directly assign or update subscriptions after independently verifying payment.

## 4. Owner edits a listing

1. Allow editing only for the owner's `draft`, `rejected`, or `paused` properties.
2. Submit changed fields to `PATCH /api/properties/:id`.
3. On success, show the listing as `pending_review` again.
4. If the subscription has expired or the plan limit has been reached, show the server's `403` message and keep the form values available for retry.

There is currently no endpoint to pause a published listing, delete a listing, or create a draft. Those controls should not be presented as working actions yet.

## 5. Super-admin reviews listings

1. Admin signs in using an operator-provisioned admin account.
2. Admin app calls `GET /api/admin/properties/pending`.
3. Admin reviews the listing and chooses publish or reject, optionally adding a note.
4. Admin app submits `POST /api/admin/properties/:id/review`.
5. Refresh the queue and show the resulting status.

Admin access should be isolated from normal navigation and gated by role checks in the UI, but the backend remains the security boundary. Do not create admin accounts through the public registration screen.

## 6. Super-admin manages plans and views analytics

1. Use `GET /api/admin/plans` to show all plans, including inactive ones.
2. Create and edit plans through the admin plan endpoints; deactivate a plan to stop offering it.
3. Manage owner subscriptions through `GET/POST/PATCH/DELETE /api/admin/subscriptions`; deletion cancels while preserving the record and audit history.
4. Hard-delete a plan only if no subscription references it. Show the API's `409` response and direct the admin to deactivate it instead.
5. Load `GET /api/admin/analytics?period=30d` and present its users, listings, subscriptions, enquiries, activity, and revenue sections as dashboard tabs.
6. Provide 7/30/90-day trend filters. Revenue remains unavailable until verified payment reporting is implemented.

## Shared request and error handling

- Use a shared API service and auth interceptor; do not put bearer-token logic in individual pages.
- Show loading indicators for network operations and disable duplicate submissions while a request is pending.
- Preserve unsent form input during transient network failures.
- Treat `400` as field/request validation, `401` as unauthenticated/expired session, `403` as permission/subscription denial, `404` as unavailable resource, and `5xx` as a retryable service problem.
- Provide offline and empty states; do not render API errors as successful empty data.
- Local development allows localhost web origins; list Capacitor/Ionic origins and any LAN-hosted frontend origin in `CORS_ORIGINS`.
