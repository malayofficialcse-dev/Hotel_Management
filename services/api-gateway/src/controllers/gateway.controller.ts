import { Controller, Get, Inject } from "@nestjs/common";
import { GatewayService } from "../services/gateway.service.js";

@Controller()
export class GatewayController {
  constructor(@Inject(GatewayService) private readonly gatewayService: GatewayService) {}

  @Get("health")
  getHealth() {
    return this.gatewayService.checkServicesHealth();
  }
}

