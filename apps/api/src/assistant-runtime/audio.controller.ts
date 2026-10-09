import { Controller, Get, NotFoundException, Param, Res } from "@nestjs/common";
import type { ServerResponse } from "node:http";
import { AudioCacheService } from "./audio-cache.service.js";

@Controller("audio")
export class AudioController {
  constructor(private readonly audioCache: AudioCacheService) {}

  @Get(":id")
  getAudio(@Param("id") id: string, @Res() res: ServerResponse): void {
    const audio = this.audioCache.get(id);
    if (!audio) {
      throw new NotFoundException("Audio object not found or expired.");
    }

    res.setHeader("Content-Type", audio.mime);
    res.setHeader("Content-Length", audio.bytes.length);
    res.setHeader("Cache-Control", "private, max-age=900");
    res.end(audio.bytes);
  }
}
