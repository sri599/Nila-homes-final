const express = require("express");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const { environment } = require("./config");
const authRoutes = require("./routes/auth");
const propertyRoutes = require("./routes/properties");
const subscriptionRoutes = require("./routes/subscriptions");
const adminRoutes = require("./routes/admin");

const app = express();

app.disable("x-powered-by");
app.use(helmet());
app.use(express.json({ limit: "32kb" }));
app.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: "draft-7",
  legacyHeaders: false,
}));

app.get("/health", (req, res) => res.json({ status: "ok" }));
app.use("/api/auth", rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
}), authRoutes);
app.use("/api/properties", propertyRoutes);
app.use("/api/subscriptions", subscriptionRoutes);
app.use("/api/admin", adminRoutes);

app.use((req, res) => res.status(404).json({ error: "Route not found" }));
app.use((error, req, res, next) => {
  console.error("Request failed", error);
  if (res.headersSent) {
    return next(error);
  }
  const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500
    ? error.status
    : 500;
  return res.status(status).json({
    error: status === 500 && environment === "production" ? "Internal server error" : error.message,
  });
});

module.exports = app;
