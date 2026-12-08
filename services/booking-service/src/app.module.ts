import { Module } from "@nestjs/common";
import { AuthGuard, BookingPermissionGuard, OptionalAuthGuard } from "./auth/auth.guards";
import { AuthService } from "./auth/auth.service";
import { BookingController } from "./booking/booking.controller";
import { BookingRepository } from "./booking/booking.repository";
import { BookingService } from "./booking/booking.service";
import { DatabaseService } from "./database/database.service";
import { RabbitMqPublisherService } from "./infrastructure/rabbitmq-publisher.service";
import { RedisHoldService } from "./infrastructure/redis-hold.service";

@Module({
  controllers: [BookingController],
  providers: [
    DatabaseService,
    BookingRepository,
    BookingService,
    AuthService,
    AuthGuard,
    OptionalAuthGuard,
    BookingPermissionGuard,
    RedisHoldService,
    RabbitMqPublisherService,
  ],
})
export class AppModule {}
