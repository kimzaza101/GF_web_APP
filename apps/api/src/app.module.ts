import { Module } from "@nestjs/common";

import { ProfileController } from "./auth/profile.controller.js";
import { SupabaseAuthGuard } from "./auth/supabase-auth.guard.js";
import { SupabaseRequestAuthenticator } from "./auth/supabase-request-authenticator.js";
import { EventController } from "./events/event.controller.js";
import { HealthController } from "./health.controller.js";
import { NoteController } from "./notes/note.controller.js";
import { TaskController } from "./tasks/task.controller.js";

@Module({
  controllers: [
    HealthController,
    ProfileController,
    TaskController,
    EventController,
    NoteController,
  ],
  providers: [SupabaseAuthGuard, SupabaseRequestAuthenticator],
})
export class AppModule {}
