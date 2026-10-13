import {
  BadGatewayException,
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  HttpException,
  NotFoundException,
  Param,
  Post,
  Body,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
  GatewayTimeoutException,
} from "@nestjs/common";
import { LocalSessionGuard } from "../local-auth/local-session.guard.js";
import type { LocalAuthenticatedRequest } from "../local-auth/local-session.guard.js";
import { PluginExecutionError, PluginRegistry } from "./plugin-registry.js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

@Controller("system-data/v1/plugins")
@UseGuards(LocalSessionGuard)
export class ReadOnlyPluginsController {
  public constructor(private readonly plugins: PluginRegistry) {}

  @Get()
  catalog(@Req() request: LocalAuthenticatedRequest) {
    const ownerId = this.assertConnectorOwner(request);
    return {
      plugins: this.plugins
        .catalog()
        .filter(({ providerType }) => providerType !== "builtin")
        .map(
          ({ id, version, providerType, capabilities, effect, enabled }) => ({
            id,
            version,
            providerType,
            capabilities,
            effect,
            enabled: enabled && this.isOwnerConfigured(ownerId),
          }),
        ),
    };
  }

  @Post(":pluginId/read")
  async read(
    @Req() request: LocalAuthenticatedRequest,
    @Param("pluginId") pluginId: string,
    @Body() input: unknown,
  ) {
    const ownerId = this.assertConnectorOwner(request);
    if (!this.isOwnerConfigured(ownerId)) {
      throw new ServiceUnavailableException(
        "Read-only connectors are disabled for this account; configure the approved owner and provider credentials.",
      );
    }
    try {
      return await this.plugins.invoke(pluginId, ownerId, input);
    } catch (error) {
      if (!(error instanceof PluginExecutionError)) throw error;
      switch (error.code) {
        case "PLUGIN_NOT_FOUND":
          throw new NotFoundException(error.message);
        case "PLUGIN_UNAVAILABLE":
          throw new ServiceUnavailableException(error.message);
        case "PLUGIN_INPUT_INVALID":
          throw new BadRequestException(error.message);
        case "PLUGIN_TIMEOUT":
          throw new GatewayTimeoutException(error.message);
        case "PLUGIN_CANCELLED":
          throw new HttpException(error.message, 499);
        case "PLUGIN_OUTPUT_INVALID":
        case "PLUGIN_EXECUTION_FAILED":
          throw new BadGatewayException(error.message);
      }
    }
  }

  private assertConnectorOwner(request: LocalAuthenticatedRequest): string {
    if (request.rev4Authentication !== "device-session") {
      throw new UnauthorizedException(
        "External connectors require a paired device session.",
      );
    }
    const ownerId = request.rev4Principal?.ownerId;
    if (!ownerId || !UUID_PATTERN.test(ownerId))
      throw new UnauthorizedException();
    const configuredOwnerId = process.env["SYSTEM_CONNECTOR_OWNER_ID"];
    if (!configuredOwnerId || !UUID_PATTERN.test(configuredOwnerId)) {
      throw new ServiceUnavailableException(
        "Read-only connectors have no approved owner configured.",
      );
    }
    if (ownerId !== configuredOwnerId) {
      throw new ForbiddenException(
        "This device session is not the approved connector owner.",
      );
    }
    return ownerId;
  }

  private isOwnerConfigured(ownerId: string): boolean {
    return (
      process.env["SYSTEM_READONLY_PLUGINS_ENABLED"] === "true" &&
      process.env["SYSTEM_CONNECTOR_OWNER_ID"] === ownerId
    );
  }
}
