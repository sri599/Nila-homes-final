const mongoose = require("mongoose");

const { Schema } = mongoose;
const objectId = Schema.Types.ObjectId;

const userSchema = new Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ["customer", "owner", "admin"], required: true },
  status: { type: String, enum: ["active", "suspended"], default: "active", required: true },
  activeListingCount: { type: Number, min: 0, default: 0, required: true },
}, { timestamps: true, versionKey: false });
userSchema.index({ createdAt: 1 });

const planSchema = new Schema({
  name: { type: String, required: true, trim: true },
  priceMinor: {
    type: Number,
    required: true,
    min: 0,
    validate: { validator: Number.isSafeInteger, message: "priceMinor must be a safe integer" },
  },
  currency: { type: String, uppercase: true, default: "INR", minlength: 3, maxlength: 3 },
  durationDays: { type: Number, required: true, min: 1, validate: Number.isInteger },
  maxActiveListings: { type: Number, required: true, min: 1, validate: Number.isInteger },
  active: { type: Boolean, default: true, required: true },
}, { timestamps: true, versionKey: false });

const subscriptionSchema = new Schema({
  userId: { type: objectId, ref: "User", required: true, index: true },
  planId: { type: objectId, ref: "Plan", required: true },
  status: { type: String, enum: ["pending", "active", "expired", "cancelled"], required: true },
  startsAt: { type: Date, default: null },
  endsAt: { type: Date, default: null },
  paymentProvider: { type: String, default: null },
  providerPaymentId: { type: String, default: null },
  providerOrderId: { type: String, default: null },
}, { timestamps: true, versionKey: false });

subscriptionSchema.index(
  { paymentProvider: 1, providerPaymentId: 1 },
  {
    unique: true,
    partialFilterExpression: { providerPaymentId: { $type: "string" } },
  },
);
subscriptionSchema.index(
  { paymentProvider: 1, providerOrderId: 1 },
  {
    unique: true,
    partialFilterExpression: { providerOrderId: { $type: "string" } },
  },
);
subscriptionSchema.index({ userId: 1, status: 1, endsAt: 1 });
subscriptionSchema.index({ createdAt: 1 });

const propertySchema = new Schema({
  ownerId: { type: objectId, ref: "User", required: true },
  title: { type: String, required: true, minlength: 5, maxlength: 120, trim: true },
  description: { type: String, required: true, minlength: 20, maxlength: 5000, trim: true },
  listingType: { type: String, enum: ["sale", "rent"], required: true },
  propertyType: { type: String, enum: ["apartment", "house", "land", "commercial", "other"], required: true },
  priceMinor: {
    type: Number,
    required: true,
    min: 1,
    validate: { validator: Number.isSafeInteger, message: "priceMinor must be a safe integer" },
  },
  areaSqft: { type: Number, required: true, min: 1, validate: Number.isInteger },
  bedrooms: { type: Number, min: 0, max: 30, default: null, validate: Number.isInteger },
  city: { type: String, required: true, minlength: 1, maxlength: 100, trim: true },
  images: {
    type: [{
      url: { type: String, required: true },
      publicId: { type: String, required: true },
    }],
    default: [],
    validate: { validator: (images) => images.length <= 3, message: "A property can have at most 3 images" },
  },
  status: {
    type: String,
    enum: ["draft", "pending_review", "published", "rejected", "paused", "expired"],
    default: "pending_review",
    required: true,
  },
}, { timestamps: true, versionKey: false });

propertySchema.index({ status: 1, city: 1, listingType: 1, propertyType: 1, createdAt: -1 });
propertySchema.index({ ownerId: 1, status: 1, createdAt: -1 });
propertySchema.index({ createdAt: 1 });

const inquirySchema = new Schema({
  propertyId: { type: objectId, ref: "Property", required: true },
  customerId: { type: objectId, ref: "User", required: true },
  message: { type: String, required: true, minlength: 1, maxlength: 2000, trim: true },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });

inquirySchema.index({ propertyId: 1, createdAt: -1 });
inquirySchema.index({ createdAt: 1 });

const adminAuditLogSchema = new Schema({
  adminId: { type: objectId, ref: "User", required: true },
  action: { type: String, required: true },
  targetType: { type: String, required: true },
  targetId: { type: objectId, required: true },
  details: { type: Schema.Types.Mixed, default: () => ({}) },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });

const analyticsDailyMetricSchema = new Schema({
  dateKey: { type: String, required: true },
  eventType: { type: String, enum: ["property_search", "property_view"], required: true },
  dimensionId: { type: String, default: "all", required: true },
  count: { type: Number, min: 1, default: 1, required: true },
}, { versionKey: false });

analyticsDailyMetricSchema.index(
  { dateKey: 1, eventType: 1, dimensionId: 1 },
  { unique: true },
);

const User = mongoose.models.User || mongoose.model("User", userSchema);
const Plan = mongoose.models.Plan || mongoose.model("Plan", planSchema);
const Subscription = mongoose.models.Subscription || mongoose.model("Subscription", subscriptionSchema);
const Property = mongoose.models.Property || mongoose.model("Property", propertySchema);
const Inquiry = mongoose.models.Inquiry || mongoose.model("Inquiry", inquirySchema);
const AdminAuditLog = mongoose.models.AdminAuditLog || mongoose.model("AdminAuditLog", adminAuditLogSchema);
const AnalyticsDailyMetric = mongoose.models.AnalyticsDailyMetric
  || mongoose.model("AnalyticsDailyMetric", analyticsDailyMetricSchema);

module.exports = {
  User,
  Plan,
  Subscription,
  Property,
  Inquiry,
  AdminAuditLog,
  AnalyticsDailyMetric,
};
