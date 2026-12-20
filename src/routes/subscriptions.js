const { Router } = require("express");
const { Plan, Subscription } = require("../models");
const { authenticate, requireRole } = require("../middleware/auth");

const router = Router();

router.get("/plans", async (req, res, next) => {
  try {
    const plans = await Plan.find({ active: true })
      .select("name priceMinor currency durationDays maxActiveListings")
      .sort({ priceMinor: 1 })
      .lean();
    return res.json({
      plans: plans.map((plan) => ({
        id: plan._id.toString(),
        name: plan.name,
        priceMinor: plan.priceMinor,
        currency: plan.currency,
        durationDays: plan.durationDays,
        maxActiveListings: plan.maxActiveListings,
      })),
    });
  } catch (error) {
    return next(error);
  }
});

router.get("/mine", authenticate, requireRole("owner"), async (req, res, next) => {
  try {
    const subscriptions = await Subscription.find({ userId: req.user.id })
      .populate({ path: "planId", select: "name maxActiveListings" })
      .sort({ createdAt: -1 })
      .limit(10)
      .lean();
    return res.json({
      subscriptions: subscriptions.map((subscription) => ({
        id: subscription._id.toString(),
        status: subscription.status,
        startsAt: subscription.startsAt,
        endsAt: subscription.endsAt,
        planName: subscription.planId ? subscription.planId.name : null,
        maxActiveListings: subscription.planId ? subscription.planId.maxActiveListings : null,
      })),
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
