const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { once } = require("node:events");

process.env.MONGODB_URI ||= "mongodb://127.0.0.1:27017/nila_homes_test";
process.env.JWT_SECRET ||= "test-secret-that-is-at-least-thirty-two-characters";
process.env.NODE_ENV = "test";
process.env.CORS_ORIGINS ||= "capacitor://localhost,ionic://localhost";

const app = require("../src/app");

let server;
let baseUrl;

before(async () => {
  server = app.listen(0);
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    server.close();
    await once(server, "close");
  }
});

test("health endpoint responds and includes security headers", async () => {
  const response = await fetch(`${baseUrl}/health`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("unknown routes return a JSON 404", async () => {
  const response = await fetch(`${baseUrl}/not-a-route`);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "Route not found" });
});

test("admin plan and analytics routes require authentication", async () => {
  const [plansResponse, analyticsResponse, subscriptionsResponse] = await Promise.all([
    fetch(`${baseUrl}/api/admin/plans`),
    fetch(`${baseUrl}/api/admin/analytics`),
    fetch(`${baseUrl}/api/admin/subscriptions`),
  ]);
  assert.equal(plansResponse.status, 401);
  assert.equal(analyticsResponse.status, 401);
  assert.equal(subscriptionsResponse.status, 401);
});

test("owner subscription mutation routes require authentication", async () => {
  const [subscribeResponse, verifyResponse] = await Promise.all([
    fetch(`${baseUrl}/api/subscriptions/507f1f77bcf86cd799439011/subscribe`, { method: "POST" }),
    fetch(`${baseUrl}/api/subscriptions/verify-payment`, { method: "POST" }),
  ]);
  assert.equal(subscribeResponse.status, 401);
  assert.equal(verifyResponse.status, 401);
});

test("registration rejects invalid input before database access", async () => {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "not-an-email", password: "short" }),
  });
  assert.equal(response.status, 400);
});

test("property detail validates ids and the enquiry route requires authentication", async () => {
  const [detailResponse, inquiryResponse] = await Promise.all([
    fetch(`${baseUrl}/api/properties/not-an-object-id`),
    fetch(`${baseUrl}/api/properties/not-an-object-id/inquiries`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "I would like to visit." }),
    }),
  ]);
  assert.equal(detailResponse.status, 400);
  assert.equal(inquiryResponse.status, 401);
});

test("CORS allows local Ionic web and mobile origins, including preflight headers", async () => {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: "OPTIONS",
    headers: {
      origin: "http://localhost:8100",
      "access-control-request-method": "POST",
      "access-control-request-headers": "authorization,content-type",
    },
  });

  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "http://localhost:8100");
  assert.match(response.headers.get("access-control-allow-headers"), /authorization/i);

  const mobileResponse = await fetch(`${baseUrl}/health`, {
    headers: { origin: "capacitor://localhost" },
  });
  assert.equal(mobileResponse.headers.get("access-control-allow-origin"), "capacitor://localhost");
});

test("CORS does not allow unknown website origins", async () => {
  const response = await fetch(`${baseUrl}/health`, {
    headers: { origin: "https://untrusted.example" },
  });
  assert.equal(response.headers.get("access-control-allow-origin"), null);
});
