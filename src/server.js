const app = require("./app");
const bootstrapAdmin = require("./bootstrap-admin");
const { connectDatabase, disconnectDatabase } = require("./db");
const { port } = require("./config");

async function start() {
  await connectDatabase();
  await bootstrapAdmin();
  const server = app.listen(port, () => {
    console.log(`Nila Homes API listening on port ${port}`);
  });

  const shutdown = (signal) => {
    console.log(`${signal} received; shutting down`);
    server.close(async (error) => {
      try {
        await disconnectDatabase();
      } catch (databaseError) {
        console.error("Error closing MongoDB connection", databaseError);
        process.exitCode = 1;
      }
      if (error) {
        console.error("Error closing HTTP server", error);
        process.exitCode = 1;
      }
    });
  };

  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
}

start().catch((error) => {
  console.error("Failed to start API", error);
  process.exitCode = 1;
});
