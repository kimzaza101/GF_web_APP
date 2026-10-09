import { Module } from "@nestjs/common";

import { ProfileController } from "./auth/profile.controller.js";
import { SupabaseAuthGuard } from "./auth/supabase-auth.guard.js";
import { SupabaseRequestAuthenticator } from "./auth/supabase-request-authenticator.js";
import { EventController } from "./events/event.controller.js";
import { HealthController } from "./health.controller.js";
import { NoteController } from "./notes/note.controller.js";
import { TaskController } from "./tasks/task.controller.js";
import { AiRunsController } from "./ai-runs/ai-runs.controller.js";
import { InternalAiRunsController } from "./ai-runs/internal-ai-runs.controller.js";

// Local SQLite & Repositories
import { LocalDatabase } from "./local-data/database.js";
import { TasksRepository } from "./local-data/tasks.repository.js";
import { EventsRepository } from "./local-data/events.repository.js";
import { NotesRepository } from "./local-data/notes.repository.js";
import { ProfilesRepository } from "./local-data/profiles.repository.js";
import { AgendaExecutor } from "./local-data/agenda-executor.js";
import { WriteToolExecutor } from "./local-data/write-tool-executor.js";
import { RemindersRepository } from "./local-data/reminders.repository.js";
import { LocalSessionService } from "./local-auth/local-session.service.js";

// Rev4 Assistant Runtime
import { Rev4SystemPortController } from "./assistant-runtime/rev4-system-port.controller.js";
import { Rev4SystemPortGuard } from "./assistant-runtime/rev4-system-port.guard.js";
import { Rev4GrantExecutionRepository } from "./assistant-runtime/rev4-grant-execution.repository.js";
import {
  Rev4ConversationController,
  Rev4RunController,
} from "./assistant-runtime/rev4-conversation.controller.js";
import { Rev4ConversationService } from "./assistant-runtime/rev4-conversation.service.js";
import { Rev4ConversationRepository } from "./assistant-runtime/rev4-conversation.repository.js";
import { Rev4RunsService } from "./assistant-runtime/rev4-runs.service.js";
import { LocalSessionController } from "./local-auth/local-session.controller.js";
import { LocalSessionGuard } from "./local-auth/local-session.guard.js";

@Module({
  controllers: [
    HealthController,
    ProfileController,
    TaskController,
    EventController,
    NoteController,
    AiRunsController,
    InternalAiRunsController,
    Rev4SystemPortController,
    LocalSessionController,
    Rev4ConversationController,
    Rev4RunController,
  ],
  providers: [
    SupabaseAuthGuard,
    SupabaseRequestAuthenticator,
    LocalDatabase,
    TasksRepository,
    EventsRepository,
    NotesRepository,
    ProfilesRepository,
    AgendaExecutor,
    WriteToolExecutor,
    RemindersRepository,
    LocalSessionService,
    LocalSessionGuard,
    Rev4SystemPortGuard,
    Rev4GrantExecutionRepository,
    Rev4ConversationRepository,
    Rev4ConversationService,
    Rev4RunsService,
  ],
})
export class AppModule {}
