# Ionic Frontend Feature Requirements

The current backend supports a small marketplace MVP. This document distinguishes what can be built against the existing API from features that need additional backend endpoints or product decisions.

## Suggested app sections

### Public/customer

- Home/search page with city, sale/rent, and property-type filters.
- Property results with loading, empty, and error states.
- Property card with title, property type, price, location, area, and bedrooms.
- Sign-in and customer/owner registration.

### Property owner

- Owner dashboard with property counts/statuses.
- “My properties” list from `GET /api/properties/mine`.
- Listing create form and edit form.
- Subscription plan list and subscription history.
- Clear subscription-required and listing-limit messaging.
- Listing review status: pending, published, rejected, paused, or expired.

### Super-admin

- Separate admin navigation and role-gated screens.
- Pending property review queue.
- Listing review details and publish/reject actions.
- Create, edit, activate/deactivate, and delete unused subscription plans.
- Analytics dashboard tabs for users, listings, subscriptions, enquiries, and activity, with 7/30/90-day trend selection.
- Revenue tab should clearly show that verified payment reporting is unavailable until a payment provider is integrated.
- Confirmation before moderation decisions and visible success/failure feedback.

## Current API-backed capabilities

| Capability | Current support |
|---|---|
| Customer/owner registration and login | Implemented |
| Public property search | Implemented; city/type/listing-type filters and offset pagination |
| Owner property list | Implemented |
| Owner property create | Implemented; requires active subscription and available plan capacity |
| Owner edit/resubmit | Implemented for draft, rejected, and paused listings |
| Subscription plan/history display | Implemented |
| Admin pending-listing queue and review | Implemented |
| Admin review audit record | Implemented |
| Admin subscription plan CRUD with reference-safe delete | Implemented |
| Admin platform analytics with period trends | Implemented; payment revenue unavailable |
| Public property detail and request-based view/search counts | Implemented |
| Customer enquiry submission and enquiry reporting | Implemented |

## Not yet available from the backend

Do not treat these as completed in the frontend until their API and behavior are agreed:

- Payment checkout, payment verification webhook, renewals, cancellations, invoices, or refunds.
- Email/phone verification, forgot/reset password, refresh tokens, or server-side logout.
- Property photos, upload/management, or image moderation.
- Owner enquiry inbox and enquiry status management.
- Saved/favorite properties.
- Owner pause/delete/draft creation endpoints.
- Admin user/subscription management and full audit-log browsing.
- Push notifications or email/SMS notifications.

## Frontend implementation guidance

- Build a shared typed API client for response models and common error handling.
- Keep the backend URL environment-specific (local, staging, production).
- Keep role-based navigation in one place; never rely on hidden buttons for authorization.
- Store access tokens securely for native devices; avoid storing long-lived credentials in browser local storage.
- Display money consistently in the plan/property currency. API monetary values are safe integers in the smallest currency unit.
- Use server listing status as the source of truth; don't optimistically show a listing as published after submission.
- Treat analytics activity totals as request counts, not unique people. Show revenue as unavailable until payment integration is complete.
- For the web build, ensure backend CORS permits only the deployed frontend origins, or use same-origin hosting.
- Design the property and category UI so property attributes can evolve, but keep the current API enums (`sale`/`rent`; `apartment`/`house`/`land`/`commercial`/`other`) as the supported values.

## Recommended delivery order

1. Authentication and public search.
2. Owner dashboard and listing create/edit/status.
3. Admin moderation screens.
4. Add subscription checkout only after the payment provider, plan rules, and expiry behavior are decided.
5. Add image upload, owner enquiry inbox, and favorites through coordinated API changes.
