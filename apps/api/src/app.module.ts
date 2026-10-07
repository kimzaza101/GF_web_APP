import { Module } from "@nestjs/common";

import { ProfileController } from "./auth/profile.controller.js";
import { SupabaseAuthGuard } from "./auth/supabase-auth.guard.js";
import { SupabaseRequestAuthenticator } from "./auth/supabase-request-authenticator.js";
import { HealthController } from "./health.controller.js";
import { TaskController } from "./tasks/task.controller.js";

@Module({
  controllers: [HealthController, ProfileController, TaskController],
  providers: [SupabaseAuthGuard, SupabaseRequestAuthenticator],
})
export class AppModule {}
