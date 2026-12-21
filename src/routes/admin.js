const { Router } = require("express");
const mongoose = require("mongoose");
const { z } = require("zod");
const {
  AdminAuditLog,
  AnalyticsDailyMetric,
  Inquiry,
  Plan,
  Property,
  Subscription,
  User,
} = require("../models");
const { authenticate, requireRole } = require("../middleware/auth");

const router = Router();
router.use(authenticate, requireRole("admin"));

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/);
const planSchema = z.object({
  name: z.string().trim().min(1).max(100),
  priceMinor: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/).transform((value) => value.toUpperCase()).default("INR"),
  durationDays: z.number().int().min(1).max(3650),
  maxActiveListings: z.number().int().min(1).max(10000),
  active: z.boolean().default(true),
});
const subscriptionStatusSchema = z.enum(["pending", "active", "expired", "cancelled"]);
const dateValueSchema = z.union([
  z.string().datetime().transform((value) => new Date(value)),
  z.date(),
  z.null(),
]);
const subscriptionCreateSchema = z.object({
  userId: objectIdSchema,
  planId: objectIdSchema,
  status: subscriptionStatusSchema.default("active"),
  startsAt: dateValueSchema.optional(),
  endsAt: dateValueSchema.optional(),
});
const subscriptionUpdateSchema = z.object({
  planId: objectIdSchema.optional(),
  status: subscriptionStatusSchema.optional(),
  startsAt: dateValueSchema.optional(),
  endsAt: dateValueSchema.optional(),
});

const periods = { "7d": 7, "30d": 30, "90d": 90 };

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function planResponse(plan) {
  return {
    id: plan._id.toString(),
    name: plan.name,
    priceMinor: plan.priceMinor,
    currency: plan.currency,
    durationDays: plan.durationDays,
    maxActiveListings: plan.maxActiveListings,
    active: plan.active,
    createdAt: plan.createdAt,
    updatedAt: plan.updatedAt,
  };
}

function subscriptionResponse(subscription) {
  return {
    id: subscription._id.toString(),
    user: subscription.userId ? {
      id: subscription.userId._id.toString(),
      email: subscription.userId.email,
    } : null,
    plan: subscription.planId ? {
      id: subscription.planId._id.toString(),
      name: subscription.planId.name,
      priceMinor: subscription.planId.priceMinor,
      currency: subscription.planId.currency,
    } : null,
    status: subscription.status,
    startsAt: subscription.startsAt,
    endsAt: subscription.endsAt,
    paymentProvider: subscription.paymentProvider,
    providerPaymentId: subscription.providerPaymentId,
    createdAt: subscription.createdAt,
    updatedAt: subscription.updatedAt,
  };
}

function periodBounds(period) {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - periods[period] + 1);
  return { start, startDay: start.toISOString().slice(0, 10) };
}

async function groupCount(Model, match, field, limit = 100) {
  return Model.aggregate([
    { $match: match },
    { $group: { _id: `$${field}`, count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
    { $limit: limit },
    { $project: { _id: 0, key: "$_id", count: 1 } },
  ]);
}

async function dailyDocumentCounts(Model, match) {
  return Model.aggregate([
    { $match: match },
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "UTC" } },
        count: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
    { $project: { _id: 0, date: "$_id", count: 1 } },
  ]);
}

async function dailyMetricCounts(eventType, startDay) {
  return AnalyticsDailyMetric.aggregate([
    { $match: { eventType, dateKey: { $gte: startDay }, ...(eventType === "property_search" ? { dimensionId: "all" } : {}) } },
    { $group: { _id: "$dateKey", count: { $sum: "$count" } } },
    { $sort: { _id: 1 } },
    { $project: { _id: 0, date: "$_id", count: 1 } },
  ]);
}

async function metricTotal(eventType, startDay) {
  const [result] = await AnalyticsDailyMetric.aggregate([
    { $match: { eventType, dateKey: { $gte: startDay } } },
    { $group: { _id: null, count: { $sum: "$count" } } },
  ]);
  return result ? result.count : 0;
}

router.get("/plans", async (req, res, next) => {
  try {
    const plans = await Plan.find().sort({ createdAt: -1 }).lean();
    return res.json({ plans: plans.map(planResponse) });
  } catch (error) {
    return next(error);
  }
});

router.post("/plans", async (req, res, next) => {
  const parsed = planSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid plan details", details: parsed.error.issues });
  }

  let session;
  try {
    session = await mongoose.startSession();
    let plan;
    await session.withTransaction(async () => {
      [plan] = await Plan.create([parsed.data], { session });
      await AdminAuditLog.create([{
        adminId: req.user.id,
        action: "plan_created",
        targetType: "plan",
        targetId: plan._id,
        details: { name: plan.name },
      }], { session });
    });
    return res.status(201).json({ plan: planResponse(plan) });
  } catch (error) {
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
});

router.patch("/plans/:id", async (req, res, next) => {
  if (!objectIdSchema.safeParse(req.params.id).success) {
    return res.status(400).json({ error: "Invalid plan id" });
  }

  const parsed = planSchema.partial().safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data || {}).length === 0) {
    return res.status(400).json({ error: "Provide valid plan fields to update" });
  }

  let session;
  try {
    session = await mongoose.startSession();
    let plan;
    await session.withTransaction(async () => {
      plan = await Plan.findByIdAndUpdate(
        req.params.id,
        { $set: parsed.data },
        { new: true, runValidators: true, session },
      );
      if (!plan) throw httpError(404, "Plan not found");

      await AdminAuditLog.create([{
        adminId: req.user.id,
        action: "plan_updated",
        targetType: "plan",
        targetId: plan._id,
        details: { updatedFields: Object.keys(parsed.data) },
      }], { session });
    });
    return res.json({ plan: planResponse(plan) });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
});

router.delete("/plans/:id", async (req, res, next) => {
  if (!objectIdSchema.safeParse(req.params.id).success) {
    return res.status(400).json({ error: "Invalid plan id" });
  }

  let session;
  try {
    session = await mongoose.startSession();
    let deletedPlan;
    await session.withTransaction(async () => {
      const plan = await Plan.findById(req.params.id).session(session);
      if (!plan) throw httpError(404, "Plan not found");

      const subscription = await Subscription.findOne({ planId: plan._id })
        .select("_id")
        .session(session)
        .lean();
      if (subscription) {
        throw httpError(409, "Plan is referenced by subscriptions; deactivate it instead of deleting it");
      }

      deletedPlan = await Plan.findOneAndDelete({ _id: plan._id }, { session });
      await AdminAuditLog.create([{
        adminId: req.user.id,
        action: "plan_deleted",
        targetType: "plan",
        targetId: plan._id,
        details: { name: plan.name },
      }], { session });
    });
    return res.json({ planId: deletedPlan._id.toString(), deleted: true });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
});

router.get("/subscriptions", async (req, res, next) => {
  const query = z.object({
    status: subscriptionStatusSchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }).safeParse(req.query);
  if (!query.success) return res.status(400).json({ error: "Invalid subscription filters" });

  try {
    const { status, page, limit } = query.data;
    const filter = status ? { status } : {};
    const [subscriptions, total] = await Promise.all([
      Subscription.find(filter)
        .populate({ path: "userId", select: "email" })
        .populate({ path: "planId", select: "name priceMinor currency" })
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Subscription.countDocuments(filter),
    ]);
    return res.json({
      subscriptions: subscriptions.map(subscriptionResponse),
      page,
      limit,
      total,
    });
  } catch (error) {
    return next(error);
  }
});

router.get("/subscriptions/:id", async (req, res, next) => {
  if (!objectIdSchema.safeParse(req.params.id).success) {
    return res.status(400).json({ error: "Invalid subscription id" });
  }
  try {
    const subscription = await Subscription.findById(req.params.id)
      .populate({ path: "userId", select: "email" })
      .populate({ path: "planId", select: "name priceMinor currency" })
      .lean();
    if (!subscription) return res.status(404).json({ error: "Subscription not found" });
    return res.json({ subscription: subscriptionResponse(subscription) });
  } catch (error) {
    return next(error);
  }
});

router.post("/subscriptions", async (req, res, next) => {
  const parsed = subscriptionCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid subscription details", details: parsed.error.issues });
  }

  let session;
  try {
    session = await mongoose.startSession();
    let subscription;
    await session.withTransaction(async () => {
      const { userId, planId, status } = parsed.data;
      const [user, plan] = await Promise.all([
        User.findOne({ _id: userId, role: "owner" }).session(session),
        Plan.findById(planId).session(session),
      ]);
      if (!user) throw httpError(404, "Property owner not found");
      if (!plan) throw httpError(404, "Plan not found");
      if (status === "active" && !plan.active) {
        throw httpError(409, "An inactive plan cannot be assigned as active");
      }

      const startsAt = parsed.data.startsAt === undefined
        ? (status === "active" ? new Date() : null)
        : parsed.data.startsAt;
      const endsAt = parsed.data.endsAt === undefined
        ? (status === "active" && startsAt
          ? new Date(startsAt.getTime() + plan.durationDays * 86400000)
          : null)
        : parsed.data.endsAt;
      if (status === "active" && (!startsAt || !endsAt || endsAt <= startsAt)) {
        throw httpError(400, "Active subscriptions require an end date after the start date");
      }

      if (status === "active") {
        await Subscription.updateMany(
          { userId, status: "active" },
          { $set: { status: "cancelled" } },
          { session },
        );
      }
      [subscription] = await Subscription.create([{
        userId,
        planId,
        status,
        startsAt,
        endsAt,
      }], { session });
      await AdminAuditLog.create([{
        adminId: req.user.id,
        action: "subscription_granted",
        targetType: "subscription",
        targetId: subscription._id,
        details: { userId, planId, status },
      }], { session });
    });

    const created = await Subscription.findById(subscription._id)
      .populate({ path: "userId", select: "email" })
      .populate({ path: "planId", select: "name priceMinor currency" })
      .lean();
    return res.status(201).json({ subscription: subscriptionResponse(created) });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
});

router.patch("/subscriptions/:id", async (req, res, next) => {
  if (!objectIdSchema.safeParse(req.params.id).success) {
    return res.status(400).json({ error: "Invalid subscription id" });
  }
  const parsed = subscriptionUpdateSchema.safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data || {}).length === 0) {
    return res.status(400).json({ error: "Provide valid subscription fields to update" });
  }

  let session;
  try {
    session = await mongoose.startSession();
    let subscription;
    await session.withTransaction(async () => {
      subscription = await Subscription.findById(req.params.id).session(session);
      if (!subscription) throw httpError(404, "Subscription not found");

      const values = parsed.data;
      const planId = values.planId || subscription.planId;
      const plan = await Plan.findById(planId).session(session);
      if (!plan) throw httpError(404, "Plan not found");
      const status = values.status || subscription.status;
      const startsAt = values.startsAt === undefined ? subscription.startsAt : values.startsAt;
      let endsAt = values.endsAt === undefined ? subscription.endsAt : values.endsAt;
      let effectiveStartsAt = startsAt;
      if (status === "active") {
        if (!plan.active) throw httpError(409, "An inactive plan cannot be assigned as active");
        effectiveStartsAt ||= new Date();
        endsAt ||= new Date(effectiveStartsAt.getTime() + plan.durationDays * 86400000);
        if (endsAt <= effectiveStartsAt) {
          throw httpError(400, "Active subscriptions require an end date after the start date");
        }
        await Subscription.updateMany(
          { userId: subscription.userId, status: "active", _id: { $ne: subscription._id } },
          { $set: { status: "cancelled" } },
          { session },
        );
      }

      subscription.planId = planId;
      subscription.status = status;
      subscription.startsAt = effectiveStartsAt;
      subscription.endsAt = endsAt;
      await subscription.save({ session });
      await AdminAuditLog.create([{
        adminId: req.user.id,
        action: "subscription_updated",
        targetType: "subscription",
        targetId: subscription._id,
        details: { updatedFields: Object.keys(values) },
      }], { session });
    });

    const updated = await Subscription.findById(subscription._id)
      .populate({ path: "userId", select: "email" })
      .populate({ path: "planId", select: "name priceMinor currency" })
      .lean();
    return res.json({ subscription: subscriptionResponse(updated) });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
});

router.delete("/subscriptions/:id", async (req, res, next) => {
  if (!objectIdSchema.safeParse(req.params.id).success) {
    return res.status(400).json({ error: "Invalid subscription id" });
  }
  let session;
  try {
    session = await mongoose.startSession();
    let subscription;
    await session.withTransaction(async () => {
      subscription = await Subscription.findByIdAndUpdate(
        req.params.id,
        { $set: { status: "cancelled" } },
        { new: true, session },
      );
      if (!subscription) throw httpError(404, "Subscription not found");
      await AdminAuditLog.create([{
        adminId: req.user.id,
        action: "subscription_cancelled",
        targetType: "subscription",
        targetId: subscription._id,
        details: {},
      }], { session });
    });
    return res.json({ subscriptionId: subscription._id.toString(), status: subscription.status });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
});

router.get("/analytics", async (req, res, next) => {
  const query = z.object({ period: z.enum(["7d", "30d", "90d"]).default("30d") })
    .safeParse(req.query);
  if (!query.success) {
    return res.status(400).json({ error: "period must be 7d, 30d, or 90d" });
  }

  try {
    const { period } = query.data;
    const { start, startDay } = periodBounds(period);
    const createdInPeriod = { createdAt: { $gte: start } };
    const metricFilter = { dateKey: { $gte: startDay } };

    const [
      userTotal,
      usersByStatus,
      userSignupsByDay,
      propertyTotal,
      propertiesByStatus,
      propertiesByListingType,
      propertiesByType,
      propertiesByCity,
      newPropertiesByDay,
      subscriptionTotal,
      subscriptionsByStatus,
      subscriptionsByPlan,
      newSubscriptionsByDay,
      inquiryTotal,
      newInquiriesByDay,
      searches,
      searchesByDay,
      propertyViews,
      propertyViewsByDay,
      topViewedRows,
    ] = await Promise.all([
      User.countDocuments(),
      groupCount(User, {}, "status"),
      dailyDocumentCounts(User, createdInPeriod),
      Property.countDocuments(),
      groupCount(Property, {}, "status"),
      groupCount(Property, {}, "listingType"),
      groupCount(Property, {}, "propertyType"),
      groupCount(Property, {}, "city", 20),
      dailyDocumentCounts(Property, createdInPeriod),
      Subscription.countDocuments(),
      groupCount(Subscription, {}, "status"),
      Subscription.aggregate([
        { $group: { _id: "$planId", count: { $sum: 1 } } },
        { $lookup: { from: Plan.collection.name, localField: "_id", foreignField: "_id", as: "plan" } },
        { $unwind: { path: "$plan", preserveNullAndEmptyArrays: true } },
        { $project: { _id: 0, planId: { $toString: "$_id" }, planName: { $ifNull: ["$plan.name", "Deleted plan"] }, count: 1 } },
        { $sort: { count: -1, planName: 1 } },
      ]),
      dailyDocumentCounts(Subscription, createdInPeriod),
      Inquiry.countDocuments(),
      dailyDocumentCounts(Inquiry, createdInPeriod),
      metricTotal("property_search", startDay),
      dailyMetricCounts("property_search", startDay),
      metricTotal("property_view", startDay),
      dailyMetricCounts("property_view", startDay),
      AnalyticsDailyMetric.aggregate([
        { $match: { eventType: "property_view", ...metricFilter, dimensionId: { $ne: "all" } } },
        { $group: { _id: "$dimensionId", count: { $sum: "$count" } } },
        { $sort: { count: -1 } },
        { $limit: 10 },
      ]),
    ]);

    const viewedIds = topViewedRows
      .map((row) => row._id)
      .filter((id) => mongoose.isObjectIdOrHexString(id));
    const viewedProperties = await Property.find({ _id: { $in: viewedIds } })
      .select("title city")
      .lean();
    const propertyById = new Map(viewedProperties.map((property) => [property._id.toString(), property]));
    const topViewedProperties = topViewedRows.map((row) => {
      const property = propertyById.get(row._id);
      return {
        propertyId: row._id,
        title: property ? property.title : "Deleted property",
        city: property ? property.city : null,
        views: row.count,
      };
    });

    return res.json({
      period,
      generatedAt: new Date().toISOString(),
      users: { total: userTotal, byStatus: usersByStatus, signupsByDay: userSignupsByDay },
      listings: {
        total: propertyTotal,
        byStatus: propertiesByStatus,
        byListingType: propertiesByListingType,
        byPropertyType: propertiesByType,
        byCity: propertiesByCity,
        newByDay: newPropertiesByDay,
      },
      subscriptions: {
        total: subscriptionTotal,
        byStatus: subscriptionsByStatus,
        byPlan: subscriptionsByPlan,
        newByDay: newSubscriptionsByDay,
      },
      enquiries: { total: inquiryTotal, newByDay: newInquiriesByDay },
      activity: {
        searches: { periodTotal: searches, byDay: searchesByDay },
        propertyViews: { periodTotal: propertyViews, byDay: propertyViewsByDay, topProperties: topViewedProperties },
      },
      revenue: {
        available: false,
        reason: "Payment processing and verified payment records are not implemented.",
      },
    });
  } catch (error) {
    return next(error);
  }
});

router.get("/properties/pending", async (req, res, next) => {
  try {
    const properties = await Property.find({ status: "pending_review" })
      .select("ownerId title description city createdAt")
      .populate({ path: "ownerId", select: "email" })
      .sort({ createdAt: 1, _id: 1 })
      .limit(100)
      .lean();
    return res.json({
      properties: properties.map((property) => ({
        id: property._id.toString(),
        ownerId: property.ownerId?._id.toString(),
        ownerEmail: property.ownerId?.email,
        title: property.title,
        description: property.description,
        city: property.city,
        createdAt: property.createdAt,
      })),
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/properties/:id/review", async (req, res, next) => {
  const params = z.object({ id: objectIdSchema }).safeParse(req.params);
  const body = z.object({ decision: z.enum(["publish", "reject"]), note: z.string().trim().max(1000).default("") })
    .safeParse(req.body);

  if (!params.success || !body.success) {
    return res.status(400).json({ error: "Invalid review request" });
  }

  let session;
  try {
    session = await mongoose.startSession();
    const status = body.data.decision === "publish" ? "published" : "rejected";
    let reviewedProperty;
    await session.withTransaction(async () => {
      reviewedProperty = await Property.findOneAndUpdate(
        { _id: params.data.id, status: "pending_review" },
        { $set: { status } },
        { new: true, session },
      );

      if (!reviewedProperty) {
        throw httpError(404, "Pending property not found");
      }

      if (body.data.decision === "reject") {
        const ownerUpdate = await User.updateOne(
          { _id: reviewedProperty.ownerId, activeListingCount: { $gte: 1 } },
          { $inc: { activeListingCount: -1 } },
          { session },
        );
        if (ownerUpdate.modifiedCount !== 1) {
          throw new Error("Property listing count is inconsistent");
        }
      }

      await AdminAuditLog.create([{
        adminId: req.user.id,
        action: `property_${body.data.decision}`,
        targetType: "property",
        targetId: reviewedProperty._id,
        details: { note: body.data.note },
      }], { session });
    });

    return res.json({ propertyId: params.data.id, status });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ error: error.message });
    }
    return next(error);
  } finally {
    if (session) {
      await session.endSession();
    }
  }
});

module.exports = router;
