const { Router } = require("express");
const mongoose = require("mongoose");
const multer = require("multer");
const { z } = require("zod");
const { Inquiry, Property, Subscription, Plan, User } = require("../models");
const { authenticate, requireRole } = require("../middleware/auth");
const { recordDailyMetric } = require("../services/analytics");
const { deleteImages, uploadImages } = require("../services/cloudinary");

const router = Router();

const integerField = (schema) => z.preprocess(
  (value) => typeof value === "string" && value.trim() !== "" ? Number(value) : value,
  schema,
);

const propertySchema = z.object({
  title: z.string().trim().min(5).max(120),
  description: z.string().trim().min(20).max(5000),
  listingType: z.enum(["sale", "rent"]),
  propertyType: z.enum(["apartment", "house", "land", "commercial", "other"]),
  priceMinor: integerField(z.number().int().positive().max(Number.MAX_SAFE_INTEGER)),
  areaSqft: integerField(z.number().int().positive()),
  bedrooms: integerField(z.number().int().min(0).max(30).nullable()).optional(),
  city: z.string().trim().min(1).max(100),
});

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 3 },
  fileFilter(req, file, callback) {
    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.mimetype)) {
      return callback(Object.assign(new Error("Only JPEG, PNG, WebP, or GIF images are allowed"), { status: 400 }));
    }
    return callback(null, true);
  },
});

function acceptPropertyImages(req, res, next) {
  imageUpload.array("images", 3)(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      return res.status(status).json({ error: error.code === "LIMIT_FILE_SIZE"
        ? "Each property image must be 5 MB or smaller"
        : "A property can have at most 3 images" });
    }
    return res.status(error.status || 400).json({ error: error.message });
  });
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function serializeProperty(property, includeStatus = false) {
  const result = {
    id: property._id.toString(),
    title: property.title,
    description: property.description,
    listingType: property.listingType,
    propertyType: property.propertyType,
    priceMinor: property.priceMinor,
    areaSqft: property.areaSqft,
    bedrooms: property.bedrooms,
    city: property.city,
    images: (property.images || []).map((image) => image.url),
    createdAt: property.createdAt,
  };

  if (includeStatus) {
    result.status = property.status;
    result.updatedAt = property.updatedAt;
  }
  return result;
}

async function getActiveEntitlement(userId, session) {
  const subscriptions = await Subscription.find({
    userId,
    status: "active",
    startsAt: { $lte: new Date() },
    endsAt: { $gt: new Date() },
  }).sort({ endsAt: -1 }).session(session);

  for (const subscription of subscriptions) {
    const plan = await Plan.findById(subscription.planId)
      .select("maxActiveListings")
      .session(session);

    if (plan) {
      return { maxActiveListings: plan.maxActiveListings };
    }
  }

  return null;
}

async function reserveListingSlot(userId, maxActiveListings, session) {
  const result = await User.updateOne(
    { _id: userId, activeListingCount: { $lt: maxActiveListings } },
    { $inc: { activeListingCount: 1 } },
    { session },
  );
  if (result.modifiedCount !== 1) {
    throw httpError(403, "Your subscription listing limit has been reached");
  }
}

router.get("/", async (req, res, next) => {
  const querySchema = z.object({
    city: z.string().trim().min(1).max(100).optional(),
    listingType: z.enum(["sale", "rent"]).optional(),
    propertyType: z.enum(["apartment", "house", "land", "commercial", "other"]).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  });
  const parsed = querySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid search filters", details: parsed.error.issues });
  }

  try {
    const { city, listingType, propertyType, limit, offset } = parsed.data;
    const filter = { status: "published" };

    if (city) {
      const escapedCity = city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.city = new RegExp(escapedCity, "i");
    }
    if (listingType) filter.listingType = listingType;
    if (propertyType) filter.propertyType = propertyType;

    const properties = await Property.find(filter)
      .select("title description listingType propertyType priceMinor areaSqft bedrooms city images createdAt")
      .sort({ createdAt: -1, _id: -1 })
      .skip(offset)
      .limit(limit)
      .lean();

    await recordDailyMetric("property_search");
    return res.json({
      properties: properties.map((property) => serializeProperty(property)),
      limit,
      offset,
    });
  } catch (error) {
    return next(error);
  }
});

router.get("/mine", authenticate, requireRole("owner"), async (req, res, next) => {
  try {
    const properties = await Property.find({ ownerId: req.user.id })
      .sort({ createdAt: -1 })
      .lean();
    return res.json({
      properties: properties.map((property) => serializeProperty(property, true)),
    });
  } catch (error) {
    return next(error);
  }
});

router.get("/:id", async (req, res, next) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    return res.status(400).json({ error: "Invalid property id" });
  }

  try {
    const property = await Property.findOne({
      _id: req.params.id,
      status: "published",
    }).lean();

    if (!property) {
      return res.status(404).json({ error: "Published property not found" });
    }

    await recordDailyMetric("property_view", property._id.toString());
    return res.json({ property: serializeProperty(property) });
  } catch (error) {
    return next(error);
  }
});

router.post("/:id/inquiries", authenticate, requireRole("customer"), async (req, res, next) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    return res.status(400).json({ error: "Invalid property id" });
  }
  const parsed = z.object({
    message: z.string().trim().min(1).max(2000),
  }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid inquiry message", details: parsed.error.issues });
  }

  try {
    const propertyExists = await Property.exists({
      _id: req.params.id,
      status: "published",
    });
    if (!propertyExists) {
      return res.status(404).json({ error: "Published property not found" });
    }

    const inquiry = await Inquiry.create({
      propertyId: req.params.id,
      customerId: req.user.id,
      message: parsed.data.message,
    });
    return res.status(201).json({
      inquiry: { id: inquiry.id, propertyId: inquiry.propertyId, createdAt: inquiry.createdAt },
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/", authenticate, requireRole("owner"), acceptPropertyImages, async (req, res, next) => {
  const parsed = propertySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid property details", details: parsed.error.issues });
  }

  let session;
  let createdProperty;
  let uploadedImages = [];
  try {
    uploadedImages = await uploadImages(req.files || []);
    session = await mongoose.startSession();
    await session.withTransaction(async () => {
      const entitlement = await getActiveEntitlement(req.user.id, session);
      if (!entitlement) {
        throw httpError(403, "An active owner subscription is required to post a property");
      }

      await reserveListingSlot(req.user.id, entitlement.maxActiveListings, session);
      [createdProperty] = await Property.create([{
        ...parsed.data,
        images: uploadedImages,
        ownerId: req.user.id,
        status: "pending_review",
      }], { session });
    });

    return res.status(201).json({
      property: {
        id: createdProperty.id,
        title: createdProperty.title,
        status: createdProperty.status,
        images: createdProperty.images.map((image) => image.url),
        createdAt: createdProperty.createdAt,
      },
    });
  } catch (error) {
    await deleteImages(uploadedImages);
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

router.patch("/:id", authenticate, requireRole("owner"), acceptPropertyImages, async (req, res, next) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    return res.status(400).json({ error: "Invalid property id" });
  }
  const parsed = propertySchema.partial().safeParse(req.body);
  if (!parsed.success || (Object.keys(parsed.data || {}).length === 0 && !(req.files || []).length)) {
    return res.status(400).json({ error: "Provide valid property fields to update" });
  }

  let session;
  let updatedProperty;
  let uploadedImages = [];
  try {
    uploadedImages = await uploadImages(req.files || []);
    session = await mongoose.startSession();
    await session.withTransaction(async () => {
      const property = await Property.findOne({
        _id: req.params.id,
        ownerId: req.user.id,
        status: { $in: ["draft", "rejected", "paused"] },
      }).session(session);

      if (!property) {
        throw httpError(404, "Editable property not found");
      }

      const entitlement = await getActiveEntitlement(req.user.id, session);
      if (!entitlement) {
        throw httpError(403, "An active owner subscription is required to resubmit a property");
      }

      if (property.images.length + uploadedImages.length > 3) {
        throw httpError(400, "A property can have at most 3 images");
      }
      await reserveListingSlot(req.user.id, entitlement.maxActiveListings, session);
      Object.assign(property, parsed.data, {
        images: [...property.images, ...uploadedImages],
        status: "pending_review",
      });
      updatedProperty = await property.save({ session });
    });

    return res.json({
      property: {
        id: updatedProperty.id,
        title: updatedProperty.title,
        status: updatedProperty.status,
        updatedAt: updatedProperty.updatedAt,
      },
    });
  } catch (error) {
    await deleteImages(uploadedImages);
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
