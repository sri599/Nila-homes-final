const { AnalyticsDailyMetric } = require("../models");

async function recordDailyMetric(eventType, dimensionId = "all") {
  const dateKey = new Date().toISOString().slice(0, 10);
  const filter = { dateKey, eventType, dimensionId };
  const update = {
    $inc: { count: 1 },
    $setOnInsert: filter,
  };

  try {
    await AnalyticsDailyMetric.updateOne(filter, update, { upsert: true });
  } catch (error) {
    if (error.code !== 11000) {
      throw error;
    }
    await AnalyticsDailyMetric.updateOne(filter, { $inc: { count: 1 } });
  }
}

module.exports = { recordDailyMetric };
