# MongoDB Atlas Setup

## Create an Atlas database

1. Create a MongoDB Atlas account and a project.
2. Create a cluster. Choose a free/shared tier if it is available for your account and region.
3. Create a database user with a strong password. This is separate from your Atlas website login.
4. Configure Network Access to allow only the IP addresses that need database access. Avoid `0.0.0.0/0` for a deployed database.
5. From the cluster's **Connect** page, choose the application connection method and copy the MongoDB connection string.
6. Replace the username/password placeholders, URL-encode special characters in the password, and include the database name `nila_homes` in the path.

Example format (not a real credential):

```text
mongodb+srv://<database-user>:<encoded-password>@<cluster-host>/nila_homes?retryWrites=true&w=majority
```

Keep the full URI private. Do not commit it to source control or paste it into public issue trackers or chat.

## Run locally

1. Copy `.env.example` to `.env`.
2. Set `MONGODB_URI` to your Atlas connection string and set a random `JWT_SECRET` of at least 32 characters.
3. Ensure Atlas Network Access permits your current development IP address.
4. Run `npm install` and `npm run dev`.

The server creates the Mongoose collections and indexes at startup. There is no SQL migration to run. The server requires a MongoDB replica set because it uses transactions for subscription listing limits and admin reviews; Atlas clusters provide this.

## Bootstrap an admin account

Before the first local startup, uncomment `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env.example` after copying it to `.env`, then set your own values. Both variables are required together. The password must be at least 12 characters and no more than 72 UTF-8 bytes.

On startup, the API creates an admin if that email is unused. If the email already belongs to an admin, it synchronizes that admin's password to the configured value. It refuses to promote an existing customer or owner account and does not reactivate a suspended admin. Remove both variables from `.env` after the account has been created or its password synchronized. Never commit `.env` or use a password shared in chat.

## Deploy the API to Render

In the Render Web Service's environment settings, add:

- `MONGODB_URI`: the Atlas connection string
- `JWT_SECRET`: a separate, strong production secret
- `JWT_EXPIRES_IN`: `1h`
- `NODE_ENV`: `production`
- `CORS_ORIGINS`: comma-separated exact origins for your deployed Ionic web app and mobile webview (for example, `https://app.example.com,capacitor://localhost,ionic://localhost`)

Configure Atlas Network Access so the Render service can reach the cluster, following Atlas and Render's current networking guidance. Prefer restricting access to known service egress IPs when your Render plan provides them; do not make the database publicly accessible to every IP as a shortcut.

For the first deployment only, you can also set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in Render's environment settings. After the service starts successfully and creates/synchronizes the account, remove both variables and redeploy. Store them only in Render's secret environment settings, never in source control.

## Add a subscription plan

Plans are stored in the `plans` collection. For a test plan, insert a document like this using Atlas Data Explorer:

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

This is example data, not a recommended price. `priceMinor` is in the smallest currency unit (for INR, paise). A plan does not activate a subscription; payment processing and subscription purchase APIs are not implemented.
