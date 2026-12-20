const bcrypt = require("bcryptjs");
const { adminEmail, adminPassword } = require("./config");
const { User } = require("./models");

async function bootstrapAdmin() {
  if (!adminEmail || !adminPassword) {
    return;
  }

  const passwordHash = await bcrypt.hash(adminPassword, 12);
  let user = await User.findOne({ email: adminEmail });

  if (user && user.role !== "admin") {
    throw new Error("ADMIN_EMAIL belongs to a non-admin account; refusing to promote it automatically");
  }

  if (!user) {
    try {
      user = await User.create({
        email: adminEmail,
        passwordHash,
        role: "admin",
        status: "active",
      });
      console.info(`Bootstrap admin account created for ${adminEmail}`);
      return;
    } catch (error) {
      if (error.code !== 11000) {
        throw error;
      }

      user = await User.findOne({ email: adminEmail });
      if (!user || user.role !== "admin") {
        throw error;
      }
    }
  }

  const updated = await User.updateOne(
    { _id: user._id, role: "admin" },
    { $set: { passwordHash } },
    { runValidators: true },
  );
  if (updated.matchedCount !== 1) {
    throw new Error("Bootstrap admin account changed while synchronizing its password");
  }
  console.info(`Bootstrap admin password synchronized for ${adminEmail}`);

  if (user.status !== "active") {
    console.warn("Bootstrap admin account is suspended and will remain unavailable for login");
  }
}

module.exports = bootstrapAdmin;
