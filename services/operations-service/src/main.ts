import dotenv from "dotenv";
dotenv.config({ override: process.env.NODE_ENV !== "production" });

async function start() {
  const [{ createApp }, { connectDatabases, disconnectDatabases }, { prisma }] = await Promise.all([
    import("./app.js"),
    import("./config/databases.js"),
    import("./domains/employee/config/database.js"),
  ]);
  if (process.env.NODE_ENV === "production" && !process.env.INTERNAL_SERVICE_TOKEN?.trim()) {
    throw new Error("Production requires an INTERNAL_SERVICE_TOKEN shared with the auth service.");
  }
  await connectDatabases();
  await prisma.$connect();
  const server = await createApp();
  const port = Number(process.env.PORT || 8020);
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(port, resolve); });
  console.log(`[Operations Service] all seven domains listening on ${port}`);
  const shutdown = async () => { server.close(); await Promise.all([disconnectDatabases(), prisma.$disconnect()]); process.exit(0); };
  process.once("SIGINT", shutdown); process.once("SIGTERM", shutdown);
}
start().catch((error) => { console.error("[Operations Service] startup failed", error); process.exitCode = 1; });
