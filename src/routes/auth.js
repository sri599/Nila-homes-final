const { Router } = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { z } = require("zod");
const { User } = require("../models");
const { jwtExpiresIn, jwtSecret } = require("../config");

const router = Router();

const credentialsSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(12).refine(
    (value) => Buffer.byteLength(value, "utf8") <= 72,
    "Password must not exceed 72 UTF-8 bytes",
  ),
});

const registerSchema = credentialsSchema.extend({
  role: z.enum(["customer", "owner"]).default("customer"),
});

function issueToken(user) {
  return jwt.sign({ sub: user.id }, jwtSecret, { expiresIn: jwtExpiresIn });
}

router.post("/register", async (req, res, next) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid registration details", details: parsed.error.issues });
  }

  try {
    const passwordHash = await bcrypt.hash(parsed.data.password, 12);
    const user = await User.create({
      email: parsed.data.email,
      passwordHash,
      role: parsed.data.role,
    });
    const userData = { id: user.id, email: user.email, role: user.role };

    return res.status(201).json({
      user: userData,
      accessToken: issueToken(userData),
      tokenType: "Bearer",
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ error: "An account with this email already exists" });
    }
    return next(error);
  }
});

router.post("/login", async (req, res, next) => {
  const parsed = credentialsSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid login details" });
  }

  try {
    const user = await User.findOne({ email: parsed.data.email }).select("+passwordHash");
    const passwordMatches = user && await bcrypt.compare(parsed.data.password, user.passwordHash);

    if (!passwordMatches || user.status !== "active") {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    const userData = { id: user.id, email: user.email, role: user.role };
    return res.json({
      user: userData,
      accessToken: issueToken(userData),
      tokenType: "Bearer",
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
