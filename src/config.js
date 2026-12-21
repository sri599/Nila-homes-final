const dotenv = require("dotenv");
const { z } = require("zod");

dotenv.config();

const optionalAdminEmail = z.preprocess(
  (value) => typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().trim().email().max(254).transform((value) => value.toLowerCase()).optional(),
);

const optionalAdminPassword = z.preprocess(
  (value) => typeof value === "string" && value.length === 0 ? undefined : value,
  z.string().min(12).refine(
    (value) => Buffer.byteLength(value, "utf8") <= 72,
    "Admin password must not exceed 72 UTF-8 bytes",
  ).optional(),
);

const optionalCredential = z.preprocess(
  (value) => typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().trim().min(1).optional(),
);

const configSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  MONGODB_URI: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().default("1h"),
  CORS_ORIGINS: z.string().default(""),
  ADMIN_EMAIL: optionalAdminEmail,
  ADMIN_PASSWORD: optionalAdminPassword,
  RAZORPAY_KEY_ID: optionalCredential,
  RAZORPAY_KEY_SECRET: optionalCredential,
  CLOUDINARY_CLOUD_NAME: optionalCredential,
  CLOUDINARY_API_KEY: optionalCredential,
  CLOUDINARY_API_SECRET: optionalCredential,
}).superRefine((config, context) => {
  if (Boolean(config.ADMIN_EMAIL) !== Boolean(config.ADMIN_PASSWORD)) {
    context.addIssue({
      code: "custom",
      path: ["ADMIN_EMAIL"],
      message: "Set both ADMIN_EMAIL and ADMIN_PASSWORD to bootstrap an admin account",
    });
  }
  for (const [first, second] of [
    ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET"],
    ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY"],
    ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_SECRET"],
  ]) {
    if (Boolean(config[first]) !== Boolean(config[second])) {
      context.addIssue({
        code: "custom",
        path: [first],
        message: `Set both ${first} and ${second}`,
      });
    }
  }
});

const parsed = configSchema.safeParse(process.env);

if (!parsed.success) {
  const errors = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
  throw new Error(`Invalid environment configuration:\n${errors.join("\n")}`);
}

const corsOrigins = parsed.data.CORS_ORIGINS
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

module.exports = {
  environment: parsed.data.NODE_ENV,
  port: parsed.data.PORT,
  mongoUri: parsed.data.MONGODB_URI,
  jwtSecret: parsed.data.JWT_SECRET,
  jwtExpiresIn: parsed.data.JWT_EXPIRES_IN,
  corsOrigins,
  adminEmail: parsed.data.ADMIN_EMAIL,
  adminPassword: parsed.data.ADMIN_PASSWORD,
  razorpayKeyId: parsed.data.RAZORPAY_KEY_ID,
  razorpayKeySecret: parsed.data.RAZORPAY_KEY_SECRET,
  cloudinaryCloudName: parsed.data.CLOUDINARY_CLOUD_NAME,
  cloudinaryApiKey: parsed.data.CLOUDINARY_API_KEY,
  cloudinaryApiSecret: parsed.data.CLOUDINARY_API_SECRET,
};
