import "reflect-metadata";
import dotenv from "dotenv";
import { resolve } from "node:path";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { ApiExceptionFilter } from "./common/api-exception.filter";

dotenv.config({ path: resolve(__dirname, "../.env") });

async function bootstrap(): Promise<void> {
  const logger = new Logger("BookingService");
  const qrSecret = process.env.QR_PASS_SECRET ?? process.env.JWT_ACCESS_SECRET ?? "";
  if (qrSecret.length < 32) {
    throw new Error(
      "QR_PASS_SECRET or JWT_ACCESS_SECRET must be configured with at least 32 characters",
    );
  }

  const app = await NestFactory.create(AppModule);
  const origins = new Set(["http://localhost:3000", "http://127.0.0.1:3000"]);
  const clientUrl = process.env.CLIENT_URL?.trim();
  if (clientUrl) origins.add(clientUrl.replace(/\/+$/, ""));
  app.enableCors({
    origin: [...origins],
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Accept", "Authorization", "Content-Type"],
    credentials: true,
  });
  app.useGlobalFilters(new ApiExceptionFilter());
  app.enableShutdownHooks();

  const port = Number(process.env.PORT ?? 8005);
  await app.listen(port, "0.0.0.0");
  logger.log(`NestJS Booking Service listening on port ${port}`);
}

void bootstrap().catch((error: unknown) => {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  console.error("Booking service startup failed:", message);
  process.exitCode = 1;
});
