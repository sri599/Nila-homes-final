const mongoose = require("mongoose");
const { mongoUri } = require("./config");
const models = require("./models");

mongoose.set("strictQuery", true);

mongoose.connection.on("error", (error) => {
  console.error("MongoDB connection error", error);
});

async function connectDatabase() {
  await mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: 10_000,
  });
  await Promise.all(Object.values(models).map((model) => model.init()));
}

async function disconnectDatabase() {
  await mongoose.disconnect();
}

module.exports = { connectDatabase, disconnectDatabase };
