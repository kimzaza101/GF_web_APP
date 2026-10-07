import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";

interface HttpResponse {
  status(code: number): HttpResponse;
  json(body: unknown): void;
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<HttpResponse>();
    const status =
      exception instanceof HttpException ? exception.getStatus() : 500;
    const exceptionResponse =
      exception instanceof HttpException ? exception.getResponse() : null;
    const message = this.messageFor(status, exceptionResponse);
    response.status(status).json({
      error: {
        code: this.codeFor(status),
        message,
        request_id: randomUUID(),
      },
    });
  }

  private messageFor(status: number, response: string | object | null): string {
    if (status >= 500) return "The request could not be completed.";
    if (typeof response === "string") return response;
    if (
      response &&
      "message" in response &&
      typeof response.message === "string"
    ) {
      return response.message;
    }
    return "The request was rejected.";
  }

  private codeFor(status: number): string {
    switch (status) {
      case 400:
        return "BAD_REQUEST";
      case 401:
        return "UNAUTHORIZED";
      case 403:
        return "FORBIDDEN";
      case 404:
        return "NOT_FOUND";
      case 409:
        return "CONFLICT";
      case 503:
        return "SERVICE_UNAVAILABLE";
      default:
        return status >= 500 ? "INTERNAL_SERVER_ERROR" : "REQUEST_REJECTED";
    }
  }
}
