const { Router } = require("express");
const mongoose = require("mongoose");
const { z } = require("zod");
const { AdminAuditLog, Property, User } = require("../models");
const { authenticate, requireRole } = require("../middleware/auth");

const router = Router();
router.use(authenticate, requireRole("admin"));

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
  const params = z.object({ id: z.string().regex(/^[0-9a-fA-F]{24}$/) }).safeParse(req.params);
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
        const error = new Error("Pending property not found");
        error.status = 404;
        throw error;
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
