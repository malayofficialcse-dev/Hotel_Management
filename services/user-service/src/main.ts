import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";
import { ValidationPipe } from "@nestjs/common";
import { env } from "./config/env.js";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const expressApp = app.getHttpAdapter().getInstance();
  expressApp.disable("x-powered-by");
  expressApp.use((_req: any, res: any, next: any) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });

  const allowedOrigins = new Set(["http://localhost:3000", "http://127.0.0.1:3000", process.env.CLIENT_URL || "http://localhost:3000"]);
  app.enableCors({ origin: [...allowedOrigins], credentials: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));

  await app.listen(env.PORT);
  console.log(`[NestJS User Service] listening on port ${env.PORT} (PostgreSQL hotel_users_db)`);
}
bootstrap();
