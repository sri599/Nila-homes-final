const crypto = require("node:crypto");
const { Router } = require("express");
const mongoose = require("mongoose");
const { z } = require("zod");
const { razorpayKeyId, razorpayKeySecret } = require("../config");
const { Plan, Subscription } = require("../models");
const { authenticate, requireRole } = require("../middleware/auth");

const router = Router();

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

async function createRazorpayOrder(plan, userId) {
  const response = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${razorpayKeyId}:${razorpayKeySecret}`).toString("base64")}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      amount: plan.priceMinor,
      currency: plan.currency,
      receipt: `sub-${Date.now()}-${crypto.randomBytes(6).toString("hex")}`,
      notes: { userId: userId.toString(), planId: plan._id.toString() },
    }),
  });
  if (!response.ok) {
    console.error("Razorpay order creation failed", { status: response.status });
    throw httpError(502, "Could not create Razorpay order");
  }
  return response.json();
}

async function fetchRazorpayPayment(paymentId) {
  const response = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: {
      authorization: `Basic ${Buffer.from(`${razorpayKeyId}:${razorpayKeySecret}`).toString("base64")}`,
    },
  });
  if (!response.ok) {
    console.error("Razorpay payment lookup failed", { status: response.status });
    throw httpError(502, "Could not verify Razorpay payment");
  }
  return response.json();
}

function hasValidSignature(orderId, paymentId, signature) {
  const expected = crypto
    .createHmac("sha256", razorpayKeySecret)
    .update(`${orderId}|${paymentId}`)
    .digest();
  const supplied = Buffer.from(signature, "hex");
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

async function activatePaidSubscription(userId, subscriptionId, paymentId) {
  const session = await mongoose.startSession();
  let subscription;
  try {
    await session.withTransaction(async () => {
      subscription = await Subscription.findOne({
        _id: subscriptionId,
        userId,
        status: "pending",
        paymentProvider: "razorpay",
      }).session(session);
      if (!subscription) {
        const alreadyActive = await Subscription.findOne({
          _id: subscriptionId,
          userId,
          status: "active",
          providerPaymentId: paymentId,
        }).session(session).lean();
        if (alreadyActive) {
          subscription = alreadyActive;
          return;
        }
        throw httpError(404, "Pending subscription not found");
      }

      const plan = await Plan.findById(subscription.planId).session(session);
      if (!plan) throw httpError(409, "The selected plan is no longer available");

      const now = new Date();
      const activeSubscriptions = await Subscription.find({
        userId,
        status: "active",
        startsAt: { $lte: now },
        endsAt: { $gt: now },
      }).session(session);
      if (activeSubscriptions.length) {
        const activePlan = await Plan.findById(activeSubscriptions[0].planId)
          .select("priceMinor currency")
          .session(session);
        if (activePlan && activePlan.currency !== plan.currency) {
          throw httpError(409, "Subscription upgrades must use the same currency");
        }
        if (activePlan && plan.priceMinor <= activePlan.priceMinor) {
          throw httpError(409, "Choose a higher-priced plan to upgrade your active subscription");
        }
        await Subscription.updateMany(
          { _id: { $in: activeSubscriptions.map((item) => item._id) } },
          { $set: { status: "cancelled" } },
          { session },
        );
      }

      subscription.status = "active";
      subscription.startsAt = now;
      subscription.endsAt = new Date(now.getTime() + plan.durationDays * 86400000);
      subscription.providerPaymentId = paymentId;
      await subscription.save({ session });
    });
    return subscription;
  } finally {
    await session.endSession();
  }
}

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
      .populate({ path: "planId", select: "name maxActiveListings priceMinor currency durationDays" })
      .sort({ createdAt: -1 })
      .limit(10)
      .lean();
    return res.json({
      subscriptions: subscriptions.map((subscription) => ({
        id: subscription._id.toString(),
        status: subscription.status,
        startsAt: subscription.startsAt,
        endsAt: subscription.endsAt,
        plan: subscription.planId ? {
          id: subscription.planId._id.toString(),
          name: subscription.planId.name,
          priceMinor: subscription.planId.priceMinor,
          currency: subscription.planId.currency,
          durationDays: subscription.planId.durationDays,
          maxActiveListings: subscription.planId.maxActiveListings,
        } : null,
      })),
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/:planId/subscribe", authenticate, requireRole("owner"), async (req, res, next) => {
  if (!mongoose.isObjectIdOrHexString(req.params.planId)) {
    return res.status(400).json({ error: "Invalid plan id" });
  }

  let session;
  try {
    const plan = await Plan.findOne({ _id: req.params.planId, active: true });
    if (!plan) return res.status(404).json({ error: "Active plan not found" });

    const now = new Date();
    const currentSubscription = await Subscription.findOne({
      userId: req.user.id,
      status: "active",
      startsAt: { $lte: now },
      endsAt: { $gt: now },
    }).populate({ path: "planId", select: "priceMinor currency" }).lean();
    if (currentSubscription?.planId && currentSubscription.planId.currency !== plan.currency) {
      return res.status(409).json({ error: "Subscription upgrades must use the same currency" });
    }
    if (currentSubscription?.planId && plan.priceMinor <= currentSubscription.planId.priceMinor) {
      return res.status(409).json({ error: "Choose a higher-priced plan to upgrade your active subscription" });
    }

    if (plan.priceMinor === 0) {
      session = await mongoose.startSession();
      let subscription;
      await session.withTransaction(async () => {
        await Subscription.updateMany(
          { userId: req.user.id, status: "active" },
          { $set: { status: "cancelled" } },
          { session },
        );
        const startsAt = new Date();
        [subscription] = await Subscription.create([{
          userId: req.user.id,
          planId: plan._id,
          status: "active",
          startsAt,
          endsAt: new Date(startsAt.getTime() + plan.durationDays * 86400000),
        }], { session });
      });
      return res.status(201).json({
        subscription: { id: subscription.id, status: subscription.status, startsAt: subscription.startsAt, endsAt: subscription.endsAt },
      });
    }

    if (!razorpayKeyId || !razorpayKeySecret) {
      throw httpError(503, "Razorpay is not configured for paid subscriptions");
    }
    const order = await createRazorpayOrder(plan, req.user.id);
    const subscription = await Subscription.create({
      userId: req.user.id,
      planId: plan._id,
      status: "pending",
      paymentProvider: "razorpay",
      providerOrderId: order.id,
    });
    return res.status(201).json({
      subscription: { id: subscription.id, status: subscription.status },
      payment: {
        provider: "razorpay",
        keyId: razorpayKeyId,
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
      },
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
});

router.post("/verify-payment", authenticate, requireRole("owner"), async (req, res, next) => {
  const body = z.object({
    subscriptionId: z.string().regex(/^[0-9a-fA-F]{24}$/),
    razorpay_order_id: z.string().min(1).max(100),
    razorpay_payment_id: z.string().min(1).max(100),
    razorpay_signature: z.string().regex(/^[0-9a-fA-F]{64}$/),
  }).safeParse(req.body);
  if (!body.success) {
    return res.status(400).json({ error: "Invalid Razorpay payment details", details: body.error.issues });
  }
  if (!razorpayKeyId || !razorpayKeySecret) {
    return res.status(503).json({ error: "Razorpay is not configured for paid subscriptions" });
  }

  try {
    const values = body.data;
    const subscription = await Subscription.findOne({
      _id: values.subscriptionId,
      userId: req.user.id,
      paymentProvider: "razorpay",
      providerOrderId: values.razorpay_order_id,
    }).populate({ path: "planId", select: "priceMinor currency" }).lean();
    if (!subscription) return res.status(404).json({ error: "Matching subscription order not found" });
    if (!hasValidSignature(values.razorpay_order_id, values.razorpay_payment_id, values.razorpay_signature)) {
      return res.status(400).json({ error: "Razorpay payment signature is invalid" });
    }

    const payment = await fetchRazorpayPayment(values.razorpay_payment_id);
    if (payment.order_id !== values.razorpay_order_id
      || payment.status !== "captured"
      || payment.amount !== subscription.planId.priceMinor
      || payment.currency !== subscription.planId.currency) {
      return res.status(409).json({ error: "Razorpay payment is not captured for the selected plan" });
    }

    const activated = await activatePaidSubscription(
      req.user.id,
      values.subscriptionId,
      values.razorpay_payment_id,
    );
    return res.json({
      subscription: {
        id: activated._id.toString(),
        status: activated.status,
        startsAt: activated.startsAt,
        endsAt: activated.endsAt,
      },
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  }
});

module.exports = router;
