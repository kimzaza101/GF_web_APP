import {
  BadRequestException,
  Body,
  CanActivate,
  ConflictException,
  Controller,
  Delete,
  Get,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  Param,
  PayloadTooLargeException,
  Post,
  Put,
  Req,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  LOCAL_FILE_MAX_BYTES,
  LOCAL_FILE_DOWNLOAD_CHUNK_BYTES,
  LocalFileDownloadManifestSchema,
  LocalFileDownloadChunkSchema,
  LocalFileListSchema,
  LocalFileOperationSchema,
  LocalFileUploadCancelSchema,
  LocalFileUploadChunkRequestSchema,
  LocalFileUploadChunkResponseSchema,
  LocalFileUploadInitRequestSchema,
  LocalFileUploadInitResponseSchema,
  LocalFileSchema,
  type LocalFile,
} from "@secretary/contracts";
import { createHash } from "node:crypto";
import { LocalSessionGuard } from "../local-auth/local-session.guard.js";
import type { LocalAuthenticatedRequest } from "../local-auth/local-session.guard.js";
import { LocalDocumentIndexer } from "./local-document-indexer.js";
import { LocalFileRepository } from "./local-file.repository.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

interface UploadedFileBuffer {
  originalname: string;
  buffer: Buffer;
}

interface BinaryResponse {
  setHeader(name: string, value: string): this;
  end(body: Buffer): void;
}

@Injectable()
export class LocalFileStorageEnabledGuard implements CanActivate {
  canActivate(): boolean {
    if (process.env.LOCAL_FILE_STORAGE_ENABLED !== "true") {
      throw new ServiceUnavailableException(
        "Local file storage is disabled by server configuration.",
      );
    }
    return true;
  }
}

/** Owner-scoped file storage and bounded text indexing inside SQLCipher. */
@Controller("system-data/v1/files")
@UseGuards(LocalSessionGuard, LocalFileStorageEnabledGuard)
export class LocalFilesController {
  public constructor(
    private readonly files: LocalFileRepository,
    private readonly indexer: LocalDocumentIndexer,
  ) {}

  @Get()
  list(@Req() request: LocalAuthenticatedRequest): LocalFile[] {
    this.assertDeviceSession(request);
    return this.parseList(this.files.list(this.ownerId(request)));
  }

  @Post()
  @UseInterceptors(
    FileInterceptor("file", {
      preservePath: false,
      limits: { fileSize: LOCAL_FILE_MAX_BYTES, files: 1, fields: 0, parts: 1 },
    }),
  )
  async upload(
    @Req() request: LocalAuthenticatedRequest,
    @UploadedFile() file: unknown,
  ): Promise<LocalFile> {
    this.assertDeviceSession(request);
    if (!isUploadedFileBuffer(file)) {
      throw new BadRequestException("Attach one file using the 'file' field.");
    }
    try {
      const ownerId = this.ownerId(request);
      const stored = this.files.create(ownerId, file.originalname, file.buffer);
      if (process.env.LOCAL_DOCUMENT_RAG_ENABLED !== "true") {
        return this.parseFile(stored);
      }
      return this.parseFile(
        (await this.indexer.index(ownerId, stored.id)) ?? stored,
      );
    } catch (error) {
      if (isFileError(error, "LOCAL_FILE_NAME_INVALID")) {
        throw new BadRequestException("The file name is invalid.");
      }
      if (isFileError(error, "LOCAL_FILE_TOO_LARGE")) {
        throw new PayloadTooLargeException("The file exceeds the 4 MiB limit.");
      }
      if (
        isFileError(error, "LOCAL_FILE_COUNT_LIMIT") ||
        isFileError(error, "LOCAL_FILE_QUOTA_EXCEEDED")
      ) {
        throw new ConflictException(
          "The local file storage quota was reached.",
        );
      }
      throw error;
    }
  }

  @Post(":id/index")
  async index(
    @Req() request: LocalAuthenticatedRequest,
    @Param("id") id: string,
  ): Promise<LocalFile> {
    this.assertDeviceSession(request);
    this.validateId(id);
    if (process.env.LOCAL_DOCUMENT_RAG_ENABLED !== "true") {
      throw new ServiceUnavailableException(
        "Local document indexing is disabled by server configuration.",
      );
    }
    const indexed = await this.indexer.index(this.ownerId(request), id);
    if (!indexed) throw new NotFoundException("File was not found.");
    return this.parseFile(indexed);
  }

  @Post("uploads")
  beginUpload(
    @Req() request: LocalAuthenticatedRequest,
    @Body() body: unknown,
  ) {
    this.assertDeviceSession(request);
    const parsed = LocalFileUploadInitRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("Invalid local file upload request.");
    }
    try {
      const upload = this.files.beginUpload(
        this.ownerId(request),
        parsed.data.file_name,
        parsed.data.size_bytes,
      );
      return LocalFileUploadInitResponseSchema.parse(upload);
    } catch (error) {
      this.throwFileError(error);
    }
  }

  @Put("uploads/:uploadId/chunks/:chunkIndex")
  putUploadChunk(
    @Req() request: LocalAuthenticatedRequest,
    @Param("uploadId") uploadId: string,
    @Param("chunkIndex") rawChunkIndex: string,
    @Body() body: unknown,
  ) {
    this.assertDeviceSession(request);
    this.validateId(uploadId);
    if (!/^(?:0|[1-9]\d{0,2})$/u.test(rawChunkIndex)) {
      throw new BadRequestException("File upload chunk index is invalid.");
    }
    const chunkIndex = Number(rawChunkIndex);
    const parsed = LocalFileUploadChunkRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("Invalid local file upload chunk.");
    }
    const content = Buffer.from(parsed.data.content_base64, "base64");
    if (content.toString("base64") !== parsed.data.content_base64) {
      throw new BadRequestException("File upload chunk encoding is invalid.");
    }
    try {
      const accepted = this.files.putUploadChunk(
        this.ownerId(request),
        uploadId,
        chunkIndex,
        content,
        parsed.data.sha256,
      );
      if (!accepted) throw new NotFoundException("File upload was not found.");
      return LocalFileUploadChunkResponseSchema.parse({
        success: true,
        upload_id: uploadId,
        chunk_index: chunkIndex,
        received: true,
      });
    } catch (error) {
      this.throwFileError(error);
    }
  }

  @Post("uploads/:uploadId/complete")
  async completeUpload(
    @Req() request: LocalAuthenticatedRequest,
    @Param("uploadId") uploadId: string,
  ): Promise<LocalFile> {
    this.assertDeviceSession(request);
    this.validateId(uploadId);
    const ownerId = this.ownerId(request);
    try {
      const file = this.files.completeUpload(ownerId, uploadId);
      if (!file) throw new NotFoundException("File upload was not found.");
      if (process.env.LOCAL_DOCUMENT_RAG_ENABLED === "true") {
        return this.parseFile(
          (await this.indexer.index(ownerId, file.id)) ?? file,
        );
      }
      return this.parseFile(file);
    } catch (error) {
      this.throwFileError(error);
    }
  }

  @Delete("uploads/:uploadId")
  cancelUpload(
    @Req() request: LocalAuthenticatedRequest,
    @Param("uploadId") uploadId: string,
  ) {
    this.assertDeviceSession(request);
    this.validateId(uploadId);
    if (!this.files.cancelUpload(this.ownerId(request), uploadId)) {
      throw new NotFoundException("File upload was not found.");
    }
    return LocalFileUploadCancelSchema.parse({
      success: true,
      upload_id: uploadId,
      action: "cancelled",
    });
  }

  @Get(":id/download-manifest")
  downloadManifest(
    @Req() request: LocalAuthenticatedRequest,
    @Param("id") id: string,
  ) {
    this.assertDeviceSession(request);
    this.validateId(id);
    const item = this.files.getContent(this.ownerId(request), id);
    if (!item) throw new NotFoundException("File was not found.");
    return LocalFileDownloadManifestSchema.parse({
      version: 1,
      file_id: id,
      file_name: item.file_name,
      total_bytes: item.size_bytes,
      chunk_bytes: LOCAL_FILE_DOWNLOAD_CHUNK_BYTES,
      chunk_count: Math.ceil(item.size_bytes / LOCAL_FILE_DOWNLOAD_CHUNK_BYTES),
      sha256: createHash("sha256").update(item.content).digest("hex"),
    });
  }

  @Get(":id/download-chunks/:chunkIndex")
  downloadChunk(
    @Req() request: LocalAuthenticatedRequest,
    @Param("id") id: string,
    @Param("chunkIndex") rawIndex: string,
  ) {
    this.assertDeviceSession(request);
    this.validateId(id);
    if (!/^[0-7]$/u.test(rawIndex))
      throw new BadRequestException("Invalid file download chunk index.");
    const item = this.files.getContent(this.ownerId(request), id);
    if (!item) throw new NotFoundException("File was not found.");
    const chunkIndex = Number(rawIndex);
    const offset = chunkIndex * LOCAL_FILE_DOWNLOAD_CHUNK_BYTES;
    if (offset >= item.size_bytes)
      throw new NotFoundException("File chunk was not found.");
    const content = item.content.subarray(
      offset,
      offset + LOCAL_FILE_DOWNLOAD_CHUNK_BYTES,
    );
    return LocalFileDownloadChunkSchema.parse({
      version: 1,
      file_id: id,
      chunk_index: chunkIndex,
      offset_bytes: offset,
      total_bytes: item.size_bytes,
      content_base64: content.toString("base64"),
      sha256: createHash("sha256").update(content).digest("hex"),
    });
  }

  @Get(":id/download")
  download(
    @Req() request: LocalAuthenticatedRequest,
    @Param("id") id: string,
    @Res() response: BinaryResponse,
  ): void {
    this.assertDeviceSession(request);
    this.validateId(id);
    const item = this.files.getContent(this.ownerId(request), id);
    if (!item) throw new NotFoundException("File was not found.");
    response
      .setHeader("Content-Type", "application/octet-stream")
      .setHeader("Content-Length", String(item.size_bytes))
      .setHeader(
        "Content-Disposition",
        `attachment; filename*=UTF-8''${encodeURIComponent(item.file_name)}`,
      )
      .setHeader("Cache-Control", "no-store")
      .setHeader("X-Content-Type-Options", "nosniff")
      .end(item.content);
  }

  @Delete(":id")
  delete(@Req() request: LocalAuthenticatedRequest, @Param("id") id: string) {
    this.assertDeviceSession(request);
    this.validateId(id);
    if (!this.files.delete(this.ownerId(request), id)) {
      throw new NotFoundException("File was not found.");
    }
    return LocalFileOperationSchema.parse({
      success: true,
      id,
      action: "deleted",
    });
  }

  private assertDeviceSession(request: LocalAuthenticatedRequest): void {
    if (request.rev4Authentication !== "device-session") {
      throw new UnauthorizedException(
        "Local file storage requires a paired device session.",
      );
    }
  }

  private ownerId(request: LocalAuthenticatedRequest): string {
    const ownerId = request.rev4Principal?.ownerId;
    if (!ownerId) throw new UnauthorizedException();
    return ownerId;
  }

  private validateId(id: string): void {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException("File id must be a valid UUID.");
    }
  }

  private throwFileError(error: unknown): never {
    if (
      error instanceof BadRequestException ||
      error instanceof NotFoundException
    ) {
      throw error;
    }
    if (isFileError(error, "LOCAL_FILE_NAME_INVALID")) {
      throw new BadRequestException("The file name is invalid.");
    }
    if (
      isFileError(error, "LOCAL_FILE_UPLOAD_SIZE_INVALID") ||
      isFileError(error, "LOCAL_FILE_UPLOAD_CHUNK_INVALID") ||
      isFileError(error, "LOCAL_FILE_UPLOAD_CHUNK_HASH_MISMATCH")
    ) {
      throw new BadRequestException("The file upload data is invalid.");
    }
    if (isFileError(error, "LOCAL_FILE_UPLOAD_CHUNK_CONFLICT")) {
      throw new ConflictException(
        "The file upload chunk conflicts with a prior upload attempt.",
      );
    }
    if (isFileError(error, "LOCAL_FILE_UPLOAD_INCOMPLETE")) {
      throw new ConflictException(
        "The file upload is missing one or more chunks.",
      );
    }
    if (isFileError(error, "LOCAL_FILE_TOO_LARGE")) {
      throw new PayloadTooLargeException("The file exceeds the 4 MiB limit.");
    }
    if (
      isFileError(error, "LOCAL_FILE_COUNT_LIMIT") ||
      isFileError(error, "LOCAL_FILE_QUOTA_EXCEEDED") ||
      isFileError(error, "LOCAL_FILE_UPLOAD_COUNT_LIMIT")
    ) {
      throw new ConflictException("The local file storage quota was reached.");
    }
    throw error;
  }

  private parseFile(value: unknown): LocalFile {
    const parsed = LocalFileSchema.safeParse(value);
    if (!parsed.success) {
      throw new InternalServerErrorException(
        "File metadata from SQLite is invalid.",
      );
    }
    return parsed.data;
  }

  private parseList(value: unknown): LocalFile[] {
    const parsed = LocalFileListSchema.safeParse(value);
    if (!parsed.success) {
      throw new InternalServerErrorException(
        "File metadata from SQLite is invalid.",
      );
    }
    return parsed.data;
  }
}

function isUploadedFileBuffer(value: unknown): value is UploadedFileBuffer {
  return (
    value !== null &&
    typeof value === "object" &&
    "originalname" in value &&
    typeof value.originalname === "string" &&
    "buffer" in value &&
    Buffer.isBuffer(value.buffer)
  );
}

function isFileError(error: unknown, code: string): error is Error {
  return error instanceof Error && error.message === code;
}
