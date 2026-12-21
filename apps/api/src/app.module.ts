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
import { RemindersController } from "./local-data/reminders.controller.js";
import { SystemDataController } from "./local-data/system-data.controller.js";
import { DeviceCalendarController } from "./local-data/device-calendar.controller.js";
import { PhoneCalendarController } from "./local-data/phone-calendar.controller.js";
import { PersonalMemoryController } from "./local-data/personal-memory.controller.js";
import { PersonalMemoryRepository } from "./local-data/personal-memory.repository.js";
import { PersonalMemoryPreferencesRepository } from "./local-data/personal-memory-preferences.repository.js";
import { LocalFilesController } from "./local-data/local-files.controller.js";
import { LocalFileStorageEnabledGuard } from "./local-data/local-files.controller.js";
import { LocalFileRepository } from "./local-data/local-file.repository.js";
import { LocalDocumentIndexer } from "./local-data/local-document-indexer.js";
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
import {
  createRecoveryTombstoneRpcClient,
  REV4_RECOVERY_TOMBSTONE_RPC,
  Rev4RecoveryTombstonesService,
} from "./assistant-runtime/rev4-recovery-tombstones.service.js";
import { Rev4RunsService } from "./assistant-runtime/rev4-runs.service.js";
import { Rev4RetentionService } from "./assistant-runtime/rev4-retention.service.js";
import { Rev4WriteConfirmationService } from "./assistant-runtime/rev4-write-confirmation.service.js";
import { LocalSessionController } from "./local-auth/local-session.controller.js";
import { LocalSessionGuard } from "./local-auth/local-session.guard.js";
import {
  GoogleCalendarReadOnlyPlugin,
  GoogleDriveMetadataReadOnlyPlugin,
  GmailReadOnlyPlugin,
} from "./plugins/google-readonly.plugins.js";
import { MoodleAssignmentsReadOnlyPlugin } from "./plugins/moodle-readonly.plugin.js";
import { PluginRegistry } from "./plugins/plugin-registry.js";
import { ReadOnlyPluginsController } from "./plugins/plugins.controller.js";
import { AudioController } from "./assistant-runtime/audio.controller.js";
import { AudioCacheService } from "./assistant-runtime/audio-cache.service.js";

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
    AudioController,
    Rev4RunController,
    RemindersController,
    DeviceCalendarController,
    PhoneCalendarController,
    SystemDataController,
    PersonalMemoryController,
    LocalFilesController,
    ReadOnlyPluginsController,
  ],
  providers: [
    SupabaseAuthGuard,
    SupabaseRequestAuthenticator,
    {
      provide: LocalDatabase,
      useFactory: () => LocalDatabase.getInstance(),
    },
    TasksRepository,
    EventsRepository,
    NotesRepository,
    PersonalMemoryRepository,
    PersonalMemoryPreferencesRepository,
    LocalFileRepository,
    LocalDocumentIndexer,
    ProfilesRepository,
    AgendaExecutor,
    WriteToolExecutor,
    RemindersRepository,
    LocalSessionService,
    LocalSessionGuard,
    LocalFileStorageEnabledGuard,
    Rev4SystemPortGuard,
    Rev4GrantExecutionRepository,
    Rev4ConversationRepository,
    Rev4ConversationService,
    Rev4WriteConfirmationService,
    Rev4RecoveryTombstonesService,
    {
      provide: REV4_RECOVERY_TOMBSTONE_RPC,
      useFactory: createRecoveryTombstoneRpcClient,
    },
    Rev4RunsService,
    Rev4RetentionService,
    AudioCacheService,
    {
      provide: PluginRegistry,
      useFactory: () =>
        new PluginRegistry([
          new GoogleCalendarReadOnlyPlugin(),
          new GmailReadOnlyPlugin(),
          new GoogleDriveMetadataReadOnlyPlugin(),
          new MoodleAssignmentsReadOnlyPlugin(),
        ]),
    },
  ],
})
export class AppModule {}
