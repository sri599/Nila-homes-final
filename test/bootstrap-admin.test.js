const assert = require("node:assert/strict");
const { test } = require("node:test");

process.env.MONGODB_URI ||= "mongodb://127.0.0.1:27017/nila_homes_test";
process.env.JWT_SECRET ||= "test-secret-that-is-at-least-thirty-two-characters";
process.env.NODE_ENV = "test";
process.env.ADMIN_EMAIL = "bootstrap-admin@example.com";
process.env.ADMIN_PASSWORD = "bootstrap-admin-password-123";

const { User } = require("../src/models");
const bootstrapAdmin = require("../src/bootstrap-admin");
const bcrypt = require("bcryptjs");

test("bootstrap creates a new admin with a bcrypt password hash", async (t) => {
  let createdUser;
  t.mock.method(User, "findOne", async () => null);
  t.mock.method(User, "create", async (document) => {
    createdUser = document;
    return document;
  });

  await bootstrapAdmin();

  assert.equal(createdUser.email, "bootstrap-admin@example.com");
  assert.equal(createdUser.role, "admin");
  assert.equal(createdUser.status, "active");
  assert.equal(await bcrypt.compare(process.env.ADMIN_PASSWORD, createdUser.passwordHash), true);
  assert.equal(Object.hasOwn(createdUser, "password"), false);
});

test("bootstrap refuses to promote an existing non-admin account", async (t) => {
  t.mock.method(User, "findOne", async () => ({ role: "owner" }));

  await assert.rejects(bootstrapAdmin(), /refusing to promote/);
});

test("bootstrap synchronizes password for an existing admin without changing status", async (t) => {
  let update;
  const existingAdmin = {
    _id: "admin-id",
    role: "admin",
    status: "active",
  };
  t.mock.method(User, "findOne", async () => existingAdmin);
  t.mock.method(User, "updateOne", async (...args) => {
    update = args;
    return { matchedCount: 1, modifiedCount: 1 };
  });

  await bootstrapAdmin();

  assert.deepEqual(update[0], { _id: "admin-id", role: "admin" });
  assert.equal(await bcrypt.compare(process.env.ADMIN_PASSWORD, update[1].$set.passwordHash), true);
  assert.deepEqual(update[2], { runValidators: true });
  assert.equal(existingAdmin.status, "active");
});
