import "reflect-metadata";

import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";

import { ApiExceptionFilter } from "./api-exception.filter.js";
import { Rev4ConversationService } from "./assistant-runtime/rev4-conversation.service.js";
import {
  getRev4GrantKeyringForRuntime,
  resolveRev4GrantProjectRoot,
} from "./assistant-runtime/rev4-grant-key-store.js";
import { AppModule } from "./app.module.js";
import { resolveSystemBindHost } from "./server-host.js";

async function bootstrap(): Promise<void> {
  if (process.env["NODE_ENV"] === "production") {
    getRev4GrantKeyringForRuntime(resolveRev4GrantProjectRoot());
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
  });
  app.useBodyParser("json", { limit: "4mb" });
  const allowedOriginsEnv = process.env["ALLOWED_ORIGINS"];
  const defaultOrigins = [
    "http://localhost:4200",
    "http://127.0.0.1:4200",
    "https://localhost",
    "capacitor://localhost",
  ];
  const allowedOrigins = allowedOriginsEnv
    ? allowedOriginsEnv
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean)
    : (
        origin: string | undefined,
        callback: (err: Error | null, allow?: boolean) => void,
      ) => {
        if (!origin) return callback(null, true);
        if (
          defaultOrigins.includes(origin) ||
          /^http:\/\/(?:192\.168\.\d+\.\d+|100\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+):4200$/u.test(
            origin,
          )
        ) {
          return callback(null, true);
        }
        callback(null, false);
      };

  app.enableCors({ origin: allowedOrigins });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());

  const port = Number(process.env["PORT"] ?? 3001);
  const host = resolveSystemBindHost(process.env["HOST"]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  await app.listen(port, host);
  await app.get(Rev4ConversationService).recoverInterruptedRuns();
}

void bootstrap();
