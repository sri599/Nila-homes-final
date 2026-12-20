const jwt = require("jsonwebtoken");
const { User } = require("../models");
const { jwtSecret } = require("../config");

async function authenticate(req, res, next) {
  const authorization = req.get("authorization");
  const match = authorization && authorization.match(/^Bearer ([^\s]+)$/);

  if (!match) {
    return res.status(401).json({ error: "Authentication required" });
  }

  try {
    const claims = jwt.verify(match[1], jwtSecret);
    const user = await User.findOne({ _id: claims.sub, status: "active" })
      .select("email role");

    if (!user) {
      return res.status(401).json({ error: "Account is unavailable" });
    }

    req.user = { id: user.id, email: user.email, role: user.role };
    return next();
  } catch (error) {
    if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError") {
      return res.status(401).json({ error: "Invalid or expired access token" });
    }
    return next(error);
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: "Insufficient permissions" });
    }
    return next();
  };
}

module.exports = { authenticate, requireRole };
