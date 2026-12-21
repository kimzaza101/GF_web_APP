import {
  Component,
  type OnInit,
  type OnDestroy,
  inject,
  signal,
  ElementRef,
  ViewChild,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import {
  IonButton,
  IonContent,
  IonHeader,
  IonNote,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from "@ionic/angular";
import {
  ChatApiService,
  ChatSubmissionRejectedError,
  type ConversationItem,
  type StreamEvent,
  type WriteConfirmationItem,
} from "../core/chat-api.service";
import { TaskApiService } from "../core/task-api.service";
import { EventApiService } from "../core/event-api.service";
import { NoteApiService } from "../core/note-api.service";
import { BehaviorPlannerService } from "../character/behavior/behavior-planner.service";
import { CharacterStageComponent } from "../character/character-stage.component";
import type { Emotion } from "../character/character-controller.contract";
import { AudioQueueService } from "../audio/audio-queue.service";
import { classifyChatInterruptCommand } from "../core/chat-interrupt.mjs";
import {
  dispatchFirstTextLatency,
  FirstTextLatencyTracker,
} from "../core/first-text-latency.mjs";
import type { FirstTextLatencySource } from "../core/first-text-latency.mjs";
import type { SynthesizedMessageAudioItem } from "../core/chat-api.service";
import { RUNTIME_CONFIG } from "../core/runtime-config";
import { SparksIconComponent } from "../ui/sparks-icon.component";
import { MobileViewportService } from "../ui/mobile-viewport.service";
import { SparksIllustrationComponent } from "../ui/sparks-illustration.component";

interface DisplayMessage {
  id: string;
  runId?: string;
  role: "user" | "assistant";
  text: string;
  createdAt?: string;
  isStreaming?: boolean;
  retrySubmission?: boolean;
}

interface PendingSubmission {
  conversationId: string;
  text: string;
  enableAudio: boolean;
  idempotencyKey: string;
  assistantMessageId: string;
  submittedAtMs: number;
  acceptanceUncertain: boolean;
}

type DisplayRunState =
  "accepted" | "running" | "completed" | "failed" | "cancelled";

const MAX_STREAM_REATTACHMENTS = 1;
const MAX_MESSAGE_UTF8_BYTES = 8192;

const RUN_STATE_LABELS: Record<DisplayRunState, string> = {
  accepted: "รอประมวลผล",
  running: "กำลังประมวลผล",
  completed: "ประมวลผลเสร็จแล้ว",
  failed: "ประมวลผลไม่สำเร็จ",
  cancelled: "หยุดการตอบแล้ว",
};

@Component({
  selector: "app-chat-page",
  standalone: true,
  imports: [
    SparksIllustrationComponent,
    SparksIconComponent,
    FormsModule,
    IonButton,
    IonContent,
    IonHeader,
    IonNote,
    IonSelect,
    IonSelectOption,
    IonSpinner,
    IonTitle,
    IonToolbar,
    CharacterStageComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>คุยกับ Sparks</ion-title>
        @if (conversations().length > 0) {
          <ion-select
            slot="end"
            aria-label="เลือกบทสนทนา"
            interface="popover"
            [value]="activeConversation()?.id"
            [disabled]="
              loading() ||
              isStreaming() ||
              hasPendingSubmission ||
              reconcilingConversation()
            "
            (ionChange)="selectConversation($event.detail.value)"
          >
            @for (conversation of conversations(); track conversation.id) {
              <ion-select-option [value]="conversation.id">
                {{ conversation.title || "บทสนทนาใหม่" }}
              </ion-select-option>
            }
          </ion-select>
        }
        <ion-button
          slot="end"
          fill="clear"
          color="primary"
          aria-label="สนทนาใหม่"
          (click)="startNewConversation()"
          [disabled]="
            loading() ||
            isStreaming() ||
            hasPendingSubmission ||
            reconcilingConversation()
          "
        >
          <app-sparks-icon name="chat/new-chat" /><span
            class="chat-action-label"
            >สนทนาใหม่</span
          >
        </ion-button>
        @if (activeConversation()) {
          <ion-button
            slot="end"
            fill="clear"
            color="primary"
            aria-label="ลบบทสนทนาและความจำที่มาจากบทสนทนานี้"
            (click)="deleteActiveConversation()"
            [disabled]="
              loading() ||
              isStreaming() ||
              hasPendingSubmission ||
              reconcilingConversation()
            "
          >
            <app-sparks-icon name="actions/delete" /><span
              class="chat-action-label"
              >ลบบทสนทนา</span
            >
          </ion-button>
        }
      </ion-toolbar>
    </ion-header>

    <ion-content class="chat-content" [scrollY]="false">
      <div class="chat-layout">
        <div class="chat-notices">
          @if (runStateLabel) {
            <ion-note color="medium" class="run-status" role="status">
              สถานะล่าสุด: {{ runStateLabel }}
            </ion-note>
          }
          @if (error()) {
            <ion-note color="danger" class="chat-error" role="alert">
              <app-sparks-illustration name="error" [size]="64" />
              {{ error() }}
            </ion-note>
          }
          @if (controlNotice()) {
            <ion-note color="medium" class="chat-control-notice" role="status">
              {{ controlNotice() }}
            </ion-note>
          }
        </div>
        <div class="character-control">
          <app-character-stage
            [active]="chatActive()"
            [emotion]="characterEmotion()"
            [speaking]="audioQueue.state() === 'playing'"
          />
        </div>

        <!-- Message Feed -->
        <div
          class="messages-container"
          #scrollContainer
          role="log"
          aria-label="ข้อความสนทนา"
          aria-live="off"
          tabindex="0"
        >
          @if (loading() && messages().length === 0) {
            <div class="center-loading">
              <img
                class="status-art"
                src="assets/ui/illustrations/thinking.jpg"
                alt=""
                width="100"
                height="86"
              />
              <ion-spinner name="crescent"></ion-spinner>
              <p>กำลังโหลดบทสนทนา...</p>
            </div>
          } @else if (messages().length === 0) {
            <div class="empty-state">
              <app-sparks-illustration name="new-message" [size]="100" />
              <h2>คุยกับ Sparks ได้เลย</h2>
              <p>ถามคำถามหรือมอบหมายงานให้เลขาได้เลย เช่น:</p>
              <div class="suggestions">
                <button
                  type="button"
                  class="suggestion-chip"
                  (click)="sendSuggestion('วันนี้มีงานอะไรบ้าง ช่วยดูให้หน่อย')"
                >
                  "วันนี้มีงานอะไรบ้าง ช่วยดูให้หน่อย"
                </button>
                <button
                  type="button"
                  class="suggestion-chip"
                  (click)="sendSuggestion('สวัสดีตอนเช้า')"
                >
                  "สวัสดีตอนเช้า"
                </button>
                <button
                  type="button"
                  class="suggestion-chip"
                  (click)="sendSuggestion('เหนื่อยกับงานจังเลย')"
                >
                  "เหนื่อยกับงานจังเลย"
                </button>
              </div>
            </div>
          } @else {
            <div class="message-feed">
              @for (msg of messages(); track msg.id) {
                <div class="message-row" [class.user-row]="msg.role === 'user'">
                  <div
                    class="bubble"
                    [class.user-bubble]="msg.role === 'user'"
                    [class.assistant-bubble]="msg.role === 'assistant'"
                  >
                    <div class="role-badge">
                      {{ msg.role === "user" ? "คุณ" : "Sparks" }}
                    </div>
                    <div class="bubble-text">{{ msg.text }}</div>

                    @if (msg.isStreaming) {
                      <div class="typing-indicator">
                        <span class="dot"></span>
                        <span class="dot"></span>
                        <span class="dot"></span>
                      </div>
                    }
                    @if (msg.retrySubmission) {
                      <ion-button
                        class="submission-retry"
                        size="small"
                        fill="outline"
                        [disabled]="isStreaming()"
                        (click)="retrySubmission(msg.id)"
                      >
                        ลองส่งรายการเดิมอีกครั้ง
                      </ion-button>
                    }
                    @if (
                      audioEnabled &&
                      msg.role === "assistant" &&
                      !msg.isStreaming &&
                      !isMessageRunActive(msg)
                    ) {
                      <div class="speech-controls">
                        @if (hasSpeech(msg.id)) {
                          <ion-button
                            size="small"
                            fill="outline"
                            (click)="playSpeech(msg.id)"
                          >
                            เล่นเสียง
                          </ion-button>
                        } @else {
                          <ion-button
                            size="small"
                            fill="outline"
                            (click)="createSpeech(msg)"
                            [disabled]="generatingAudioFor() !== null"
                          >
                            {{
                              generatingAudioFor() === msg.id
                                ? "กำลังสร้างเสียง…"
                                : "สร้างเสียง"
                            }}
                          </ion-button>
                        }
                      </div>
                    }
                  </div>
                </div>
              }
              @for (item of writeConfirmations(); track item.confirmationId) {
                <div
                  class="agenda-card write-confirmation-card"
                  role="region"
                  aria-label="รายการรอยืนยันการบันทึกข้อมูล"
                >
                  <div class="agenda-header">
                    <app-sparks-icon
                      [name]="
                        decidingConfirmationId() === item.confirmationId
                          ? 'ai/executing'
                          : item.status === 'pending'
                            ? 'ai/proposal-pending'
                            : item.status === 'confirmed'
                              ? 'ai/approve'
                              : 'ai/reject'
                      "
                    />
                    คำสั่งเปลี่ยนแปลงข้อมูล ({{
                      writeConfirmationStatusLabel(item.status)
                    }})
                  </div>
                  <div class="agenda-section">
                    {{ item.summary }}
                  </div>
                  <details class="proposal-details">
                    <summary>รายละเอียดคำสั่ง</summary>
                    <p>คำสั่ง: {{ item.toolName }}</p>
                    <pre>{{ formatProposalArguments(item) }}</pre>
                    <p>หมดอายุ: {{ formatProposalExpiry(item.expiresAt) }}</p>
                  </details>
                  @if (decidingConfirmationId() === item.confirmationId) {
                    <p role="status">กำลังดำเนินการกับระบบ…</p>
                  }
                  @if (item.status === "confirmed" && item.resultEntityId) {
                    <p class="proposal-result" role="status">
                      <img
                        src="assets/ui/illustrations/success.jpg"
                        alt=""
                        width="64"
                        height="56"
                      />ระบบบันทึกผลแล้ว
                    </p>
                  }
                  @if (item.errorCode) {
                    <p class="proposal-result" role="alert">
                      {{ item.errorCode }}
                    </p>
                  }
                  @if (item.status === "pending") {
                    <div class="speech-controls">
                      <ion-button
                        size="small"
                        color="primary"
                        [disabled]="decidingConfirmationId() !== null"
                        (click)="confirmWriteProposal(item)"
                      >
                        <app-sparks-icon name="ai/approve" />
                        {{
                          decidingConfirmationId() === item.confirmationId
                            ? "กำลังยืนยัน…"
                            : "ยืนยันรายการ"
                        }}
                      </ion-button>
                      <ion-button
                        size="small"
                        color="medium"
                        fill="outline"
                        [disabled]="decidingConfirmationId() !== null"
                        (click)="cancelWriteProposal(item)"
                      >
                        <app-sparks-icon name="ai/reject" />ยกเลิก
                      </ion-button>
                    </div>
                  }
                </div>
              }
            </div>
          }
        </div>

        <!-- Input Bar -->
        <div class="input-bar">
          <textarea
            rows="1"
            class="chat-input"
            aria-label="ข้อความถึง Sparks"
            [(ngModel)]="inputText"
            (keydown.enter)="onEnter($event)"
            placeholder="พิมพ์คุยกับ Sparks…"
            [disabled]="
              cancelling() || hasPendingSubmission || reconcilingConversation()
            "
          ></textarea>
          <div
            class="composer-actions"
            role="group"
            aria-label="ควบคุมข้อความและเสียง"
          >
            <ion-button
              class="send-button"
              color="primary"
              (click)="handleSend()"
              [disabled]="!canSubmitChatInput()"
            >
              <app-sparks-icon name="chat/send" />
              {{ isStreaming() ? "ควบคุม" : "ส่ง" }}
            </ion-button>
            <ion-button
              class="send-button run-cancel-button"
              color="danger"
              fill="outline"
              (click)="cancelCurrentRun()"
              [class.run-cancel-button-idle]="!isStreaming()"
              [disabled]="!isStreaming() || cancelling() || !activeRunId()"
              [attr.aria-hidden]="!isStreaming()"
              [attr.tabindex]="isStreaming() ? 0 : -1"
            >
              <app-sparks-icon name="chat/stop-response" />
              {{ cancelling() ? "กำลังหยุด…" : "หยุด" }}
            </ion-button>
            @if (
              audioQueue.state() === "playing" ||
              audioQueue.state() === "buffering"
            ) {
              <ion-button
                class="send-button"
                fill="outline"
                (click)="pauseSpeech()"
              >
                พักเสียง
              </ion-button>
              <ion-button
                class="send-button"
                fill="outline"
                (click)="stopSpeech()"
              >
                หยุดเสียง
              </ion-button>
            } @else if (audioQueue.state() === "paused") {
              <ion-button
                class="send-button"
                fill="outline"
                (click)="resumeSpeech()"
              >
                เล่นต่อ
              </ion-button>
              <ion-button
                class="send-button"
                fill="outline"
                (click)="stopSpeech()"
              >
                หยุดเสียง
              </ion-button>
            }
          </div>
        </div>
      </div>
    </ion-content>
  `,
  styles: [
    `
      .chat-content {
        --background: #f8fafc;
      }
      .speech-controls {
        display: flex;
        gap: 8px;
        margin-top: 8px;
      }
      .submission-retry {
        display: flex;
        margin-top: 8px;
      }
      .chat-error {
        display: block;
        padding: 8px 16px;
      }
      .chat-control-notice,
      .run-status {
        display: block;
        padding: 4px 16px;
      }
      .chat-layout {
        display: flex;
        flex-direction: column;
        height: 100%;
        max-width: 800px;
        margin: 0 auto;
      }
      .chat-notices {
        flex: 0 0 auto;
        max-height: 25%;
        overflow-y: auto;
      }
      .chat-layout {
        min-height: 0;
      }
      .character-control,
      .input-bar {
        flex-shrink: 0;
      }
      .messages-container {
        min-height: 0;
      }
      .chat-input {
        resize: vertical;
        min-height: 44px;
        max-height: 120px;
        font-family: inherit;
        line-height: 1.5;
      }
      .status-art {
        object-fit: contain;
      }
      .proposal-details {
        margin-top: 10px;
        font-size: 13px;
      }
      .proposal-details summary {
        min-height: 44px;
        display: flex;
        align-items: center;
        cursor: pointer;
        text-decoration: underline;
        text-underline-offset: 3px;
      }
      .proposal-details pre {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        font-size: 12px;
      }
      .proposal-result {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 13px;
      }
      .character-control {
        display: grid;
        justify-items: start;
        gap: 4px;
        padding: 4px 16px 0;
      }
      .messages-container {
        flex: 1;
        overflow-y: auto;
        padding: 16px;
      }
      .center-loading {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        height: 100%;
        color: #64748b;
      }
      .empty-state {
        text-align: center;
        padding: 48px 16px;
        color: #475569;
      }
      .greeting-icon {
        font-size: 48px;
        margin-bottom: 12px;
      }
      .suggestions {
        display: flex;
        flex-direction: column;
        gap: 8px;
        align-items: center;
        margin-top: 16px;
      }
      .suggestion-chip {
        background: #ffffff;
        border: 1px solid #cbd5e1;
        border-radius: 20px;
        padding: 8px 16px;
        font-size: 14px;
        color: #1e293b;
        cursor: pointer;
        transition: all 0.2s;
      }
      .suggestion-chip:hover {
        background: #e2e8f0;
      }
      .message-feed {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .message-row {
        display: flex;
        justify-content: flex-start;
      }
      .message-row.user-row {
        justify-content: flex-end;
      }
      .bubble {
        max-width: 85%;
        padding: 12px 16px;
        border-radius: 16px;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
      }
      .user-bubble {
        background: #2563eb;
        color: #ffffff;
        border-bottom-right-radius: 4px;
      }
      .assistant-bubble {
        background: #ffffff;
        color: #1e293b;
        border-bottom-left-radius: 4px;
        border: 1px solid #e2e8f0;
      }
      .role-badge {
        font-size: 11px;
        font-weight: 600;
        margin-bottom: 4px;
        opacity: 0.8;
      }
      .bubble-text {
        font-size: 15px;
        line-height: 1.5;
        white-space: pre-wrap;
      }
      .agenda-card {
        margin-top: 8px;
        padding: 10px;
        background: #f1f5f9;
        border-radius: 8px;
        border: 1px solid #cbd5e1;
      }
      .agenda-header {
        font-weight: 600;
        font-size: 13px;
        color: #1e293b;
        margin-bottom: 6px;
      }
      .agenda-section {
        font-size: 13px;
        color: #334155;
        margin-top: 4px;
      }
      .agenda-section ul {
        margin: 4px 0 0 16px;
        padding: 0;
      }
      .typing-indicator {
        display: flex;
        gap: 4px;
        margin-top: 6px;
      }
      .typing-indicator .dot {
        width: 6px;
        height: 6px;
        background: #94a3b8;
        border-radius: 50%;
        animation: blink 1.2s infinite ease-in-out;
      }
      .typing-indicator .dot:nth-child(2) {
        animation-delay: 0.2s;
      }
      .typing-indicator .dot:nth-child(3) {
        animation-delay: 0.4s;
      }
      @keyframes blink {
        0%,
        80%,
        100% {
          opacity: 0.3;
        }
        40% {
          opacity: 1;
        }
      }
      .input-bar {
        display: flex;
        gap: 8px;
        padding: 12px;
        background: #ffffff;
        border-top: 1px solid #e2e8f0;
      }
      .chat-input {
        flex: 1;
        min-width: 0;
        border: 1px solid #cbd5e1;
        border-radius: 20px;
        padding: 8px 16px;
        font-size: 15px;
        outline: none;
      }
      .chat-input:focus {
        border-color: #2563eb;
      }
      .send-button {
        --border-radius: 20px;
      }
      .composer-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }
      .run-cancel-button-idle {
        visibility: hidden;
        pointer-events: none;
      }
    `,
  ],
})
export class ChatPageComponent implements OnInit, OnDestroy {
  readonly viewport = inject(MobileViewportService);
  private readonly chatApi = inject(ChatApiService);
  private readonly taskApi = inject(TaskApiService, { optional: true });
  private readonly eventApi = inject(EventApiService, { optional: true });
  private readonly noteApi = inject(NoteApiService, { optional: true });
  private readonly behavior = inject(BehaviorPlannerService);
  private readonly runtimeConfig = inject(RUNTIME_CONFIG);
  readonly audioQueue = inject(AudioQueueService);

  readonly loading = signal(false);
  readonly reconcilingConversation = signal(false);
  readonly isStreaming = signal(false);
  readonly conversations = signal<ConversationItem[]>([]);
  readonly activeConversation = signal<ConversationItem | null>(null);
  readonly messages = signal<DisplayMessage[]>([]);
  readonly writeConfirmations = signal<WriteConfirmationItem[]>([]);
  readonly decidingConfirmationId = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly controlNotice = signal<string | null>(null);
  readonly activeRunId = signal<string | null>(null);
  readonly runState = signal<DisplayRunState | null>(null);
  readonly cancelling = signal(false);
  readonly pendingSubmissionAssistantId = signal<string | null>(null);
  readonly speechMessageIds = signal<ReadonlySet<string>>(new Set());
  readonly generatingAudioFor = signal<string | null>(null);
  readonly chatActive = signal(true);
  readonly characterEmotion = signal<Emotion>("neutral");

  inputText = "";
  private stopStream?: () => void;
  private resumeAbort?: AbortController;
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  private destroyed = false;
  private readonly firstTextLatency = new FirstTextLatencyTracker();
  private pendingSubmission?: PendingSubmission;
  private writeConfirmationScope = 0;
  private writeConfirmationListRequest = 0;
  private speechPlaybackIntent = 0;
  private readonly generatedSpeech = new Map<
    string,
    {
      conversationId: string;
      items: Array<SynthesizedMessageAudioItem & { url: string }>;
    }
  >();
  private readonly streamedAudioChains = new Map<string, Promise<void>>();
  private activeAudioDownloads = 0;
  private readonly waitingAudioDownloads: Array<() => void> = [];
  private readonly streamedAudioChunkIds = new Map<string, Set<string>>();
  private readonly streamedAudioRunByMessage = new Map<string, string>();
  private readonly mutedStreamAudioRuns = new Set<string>();
  private readonly locallyStoppedStreamRuns = new Set<string>();
  private readonly lastRunEventSequences = new Map<string, number>();

  get audioEnabled(): boolean {
    return this.runtimeConfig.systemAudioEnabled;
  }

  get runStateLabel(): string | null {
    const state = this.runState();
    return state === null ? null : RUN_STATE_LABELS[state];
  }

  isMessageRunActive(message: DisplayMessage): boolean {
    return this.isStreaming() && message.runId === this.activeRunId();
  }

  get hasPendingSubmission(): boolean {
    return this.pendingSubmissionAssistantId() !== null;
  }

  @ViewChild("scrollContainer") scrollContainer?: ElementRef<HTMLDivElement>;

  async ngOnInit(): Promise<void> {
    window.addEventListener("online", this.handleBrowserOnline);
    await this.loadConversations();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    window.removeEventListener("online", this.handleBrowserOnline);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = undefined;
    this.chatActive.set(false);
    for (const runId of this.streamedAudioChains.keys()) {
      this.mutedStreamAudioRuns.add(runId);
    }
    if (this.stopStream) {
      this.stopStream();
    }
    this.resumeAbort?.abort();
    this.firstTextLatency.clear();
    this.clearGeneratedSpeech();
  }

  private readonly handleBrowserOnline = (): void => {
    if (this.destroyed) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      void this.reconcileAfterReconnect();
    }, 250);
  };

  private async reconcileAfterReconnect(): Promise<void> {
    const conversationId = this.activeConversation()?.id;
    if (
      this.destroyed ||
      this.loading() ||
      this.reconcilingConversation() ||
      this.hasPendingSubmission ||
      this.cancelling() ||
      this.isStreaming()
    ) {
      return;
    }

    this.reconcilingConversation.set(true);
    try {
      if (!conversationId) {
        await this.loadConversations();
        return;
      }
      await this.loadMessages(conversationId);
      if (
        this.destroyed ||
        this.activeConversation()?.id !== conversationId ||
        this.loading() ||
        this.hasPendingSubmission ||
        this.isStreaming()
      ) {
        return;
      }
      await this.resumeActiveRun(conversationId);
    } finally {
      this.reconcilingConversation.set(false);
    }
  }

  ionViewWillLeave(): void {
    // Keep the loaded model on Ionic's cached route, without drawing off screen.
    this.chatActive.set(false);
  }

  ionViewWillEnter(): void {
    this.chatActive.set(true);
  }

  async loadConversations(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const list = await this.chatApi.listConversations();
      if (this.destroyed || this.isStreaming()) return;
      this.conversations.set(list);
      this.runState.set(null);
      if (list.length > 0) {
        this.activateConversation(list[0]);
        await this.loadMessages(list[0].id);
        await this.resumeActiveRun(list[0].id);
      } else {
        this.activateConversation(null);
        this.messages.set([]);
        this.runState.set(null);
      }
    } catch (cause) {
      if (this.destroyed || this.isStreaming()) return;
      this.error.set(
        cause instanceof Error ? cause.message : "โหลดบทสนทนาไม่สำเร็จ",
      );
    } finally {
      this.loading.set(false);
    }
  }

  async startNewConversation(): Promise<void> {
    if (this.hasPendingSubmission || this.reconcilingConversation()) return;
    this.error.set(null);
    this.loading.set(true);
    try {
      await this.createConversation();
    } catch (cause) {
      this.error.set(
        cause instanceof Error ? cause.message : "เริ่มบทสนทนาใหม่ไม่สำเร็จ",
      );
    } finally {
      this.loading.set(false);
    }
  }

  async deleteActiveConversation(): Promise<void> {
    const conversation = this.activeConversation();
    if (
      !conversation ||
      this.isStreaming() ||
      this.hasPendingSubmission ||
      this.reconcilingConversation()
    )
      return;
    const confirmed = window.confirm(
      "ลบบทสนทนา ข้อความ run และความจำที่ได้จากบทสนทนานี้ออกจากเครื่องอย่างถาวรหรือไม่?",
    );
    if (!confirmed) return;
    this.loading.set(true);
    this.error.set(null);
    try {
      await this.chatApi.deleteConversation(conversation.id);
      this.clearGeneratedSpeech(conversation.id);
      const remaining = this.conversations().filter(
        (item) => item.id !== conversation.id,
      );
      this.conversations.set(remaining);
      this.activateConversation(null);
      this.runState.set(null);
      this.messages.set([]);
      if (remaining.length > 0) {
        this.activateConversation(remaining[0]);
        await this.loadMessages(remaining[0].id);
        await this.resumeActiveRun(remaining[0].id);
      }
    } catch (cause) {
      this.error.set(
        cause instanceof Error ? cause.message : "ลบบทสนทนาไม่สำเร็จ",
      );
    } finally {
      this.loading.set(false);
    }
  }

  async selectConversation(id: string | null | undefined): Promise<void> {
    if (
      !id ||
      this.isStreaming() ||
      this.hasPendingSubmission ||
      this.loading() ||
      this.reconcilingConversation()
    )
      return;
    const selected = this.conversations().find((item) => item.id === id);
    if (!selected) return;
    this.reconcilingConversation.set(true);
    try {
      if (selected.id !== this.activeConversation()?.id) {
        this.clearGeneratedSpeech();
        this.runState.set(null);
      }
      this.activateConversation(selected);
      this.error.set(null);
      await this.loadMessages(selected.id);
      if (!this.destroyed && this.activeConversation()?.id === selected.id) {
        await this.resumeActiveRun(selected.id);
      }
    } finally {
      this.reconcilingConversation.set(false);
    }
  }

  async loadMessages(conversationId: string): Promise<void> {
    try {
      const rawMessages = await this.chatApi.listMessages(conversationId);
      if (this.destroyed || this.activeConversation()?.id !== conversationId)
        return;
      const displayMsgs: DisplayMessage[] = rawMessages.map((m) => ({
        id: m.id,
        runId: m.runId,
        role: m.role,
        text: m.content,
        createdAt: m.createdAt,
      }));
      this.messages.set(displayMsgs);
      this.error.set(null);
      await this.loadWriteConfirmations(conversationId);
      this.scrollToBottom();
    } catch (cause) {
      if (this.destroyed || this.activeConversation()?.id !== conversationId)
        return;
      this.messages.set([]);
      this.writeConfirmations.set([]);
      this.error.set(
        cause instanceof Error ? cause.message : "โหลดข้อความไม่สำเร็จ",
      );
    }
  }

  async loadWriteConfirmations(conversationId: string): Promise<void> {
    const scope = this.writeConfirmationScope;
    const request = ++this.writeConfirmationListRequest;
    const stillCurrent = () =>
      this.isWriteConfirmationScopeCurrent(conversationId, scope) &&
      this.writeConfirmationListRequest === request;
    try {
      const items = await this.chatApi.listWriteConfirmations(conversationId);
      if (!stillCurrent()) return;
      this.writeConfirmations.set(
        items.filter((item) => item.conversationId === conversationId),
      );
    } catch {
      // Keep the transcript visible without leaving unverified proposal cards.
      if (stillCurrent()) this.writeConfirmations.set([]);
    }
  }

  private activateConversation(conversation: ConversationItem | null): void {
    if (conversation?.id !== this.activeConversation()?.id) {
      this.writeConfirmationScope += 1;
      this.writeConfirmationListRequest += 1;
      this.writeConfirmations.set([]);
      this.decidingConfirmationId.set(null);
      this.controlNotice.set(null);
    }
    this.activeConversation.set(conversation);
  }

  private isWriteConfirmationScopeCurrent(
    conversationId: string,
    scope: number,
  ): boolean {
    return (
      !this.destroyed &&
      this.activeConversation()?.id === conversationId &&
      this.writeConfirmationScope === scope
    );
  }

  private isCurrentWriteProposal(item: WriteConfirmationItem): boolean {
    return (
      item.conversationId === this.activeConversation()?.id &&
      item.status === "pending" &&
      this.writeConfirmations().some(
        (current) =>
          current.confirmationId === item.confirmationId &&
          current.actionHash === item.actionHash &&
          current.status === "pending",
      )
    );
  }

  writeConfirmationStatusLabel(
    status: WriteConfirmationItem["status"],
  ): string {
    switch (status) {
      case "pending":
        return "รอยืนยัน";
      case "confirmed":
        return "ยืนยันแล้ว";
      case "cancelled":
        return "ยกเลิกแล้ว";
      case "expired":
        return "หมดอายุ";
      case "conflict":
        return "ข้อมูลถูกแก้ไขไปก่อนแล้ว";
      default:
        return "ไม่สำเร็จ";
    }
  }

  formatProposalArguments(item: WriteConfirmationItem): string {
    return JSON.stringify(item.arguments, null, 2);
  }
  formatProposalExpiry(instant: string): string {
    return new Intl.DateTimeFormat("th-TH", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: "Asia/Bangkok",
    }).format(new Date(instant));
  }

  async confirmWriteProposal(item: WriteConfirmationItem): Promise<void> {
    const conversationId = this.activeConversation()?.id;
    if (
      !conversationId ||
      !this.isCurrentWriteProposal(item) ||
      this.decidingConfirmationId()
    ) {
      return;
    }
    const scope = this.writeConfirmationScope;
    this.writeConfirmationListRequest += 1;
    this.decidingConfirmationId.set(item.confirmationId);
    this.error.set(null);
    try {
      const decision = await this.chatApi.confirmWriteConfirmation(
        conversationId,
        item.confirmationId,
        item.actionHash,
      );
      if (this.isWriteConfirmationScopeCurrent(conversationId, scope)) {
        this.writeConfirmationListRequest += 1;
        this.writeConfirmations.update((list) =>
          list.map((entry) =>
            entry.confirmationId === item.confirmationId
              ? decision.confirmation
              : entry,
          ),
        );
        this.controlNotice.set(`บันทึกเรียบร้อย: ${item.summary}`);
      }
      await this.refreshBusinessDataAfterConfirmation(
        item.toolName,
        item.confirmationId,
        decision.result?.entity,
      );
    } catch (cause) {
      if (!this.isWriteConfirmationScopeCurrent(conversationId, scope)) return;
      this.error.set(
        cause instanceof Error ? cause.message : "ยืนยันรายการไม่สำเร็จ",
      );
      await this.loadWriteConfirmations(conversationId);
    } finally {
      if (this.isWriteConfirmationScopeCurrent(conversationId, scope)) {
        this.decidingConfirmationId.set(null);
      }
    }
  }

  async cancelWriteProposal(item: WriteConfirmationItem): Promise<void> {
    const conversationId = this.activeConversation()?.id;
    if (
      !conversationId ||
      !this.isCurrentWriteProposal(item) ||
      this.decidingConfirmationId()
    ) {
      return;
    }
    const scope = this.writeConfirmationScope;
    this.writeConfirmationListRequest += 1;
    this.decidingConfirmationId.set(item.confirmationId);
    this.error.set(null);
    try {
      const decision = await this.chatApi.cancelWriteConfirmation(
        conversationId,
        item.confirmationId,
      );
      if (!this.isWriteConfirmationScopeCurrent(conversationId, scope)) return;
      this.writeConfirmationListRequest += 1;
      this.writeConfirmations.update((list) =>
        list.map((entry) =>
          entry.confirmationId === item.confirmationId
            ? decision.confirmation
            : entry,
        ),
      );
      this.controlNotice.set(`ยกเลิกรายการแล้ว: ${item.summary}`);
    } catch (cause) {
      if (!this.isWriteConfirmationScopeCurrent(conversationId, scope)) return;
      this.error.set(
        cause instanceof Error ? cause.message : "ยกเลิกรายการไม่สำเร็จ",
      );
      await this.loadWriteConfirmations(conversationId);
    } finally {
      if (this.isWriteConfirmationScopeCurrent(conversationId, scope)) {
        this.decidingConfirmationId.set(null);
      }
    }
  }

  private async refreshBusinessDataAfterConfirmation(
    toolName: WriteConfirmationItem["toolName"],
    confirmationId: string,
    entity?: unknown,
  ): Promise<void> {
    if (
      toolName === "tasks.create" ||
      toolName === "tasks.update" ||
      toolName === "tasks.complete"
    ) {
      await this.taskApi?.refreshAfterConfirmedWrite(confirmationId, entity);
    } else if (toolName === "events.create" || toolName === "events.update") {
      await this.eventApi?.refreshAfterConfirmedWrite(confirmationId, entity);
    } else if (toolName === "notes.create" || toolName === "notes.update") {
      await this.noteApi?.refreshAfterConfirmedWrite(confirmationId, entity);
    }
  }

  sendSuggestion(text: string): void {
    this.inputText = text;
    this.handleSend();
  }

  onEnter(event: Event): void {
    const key = event as KeyboardEvent;
    if (
      this.viewport?.mobile() ||
      key.shiftKey ||
      key.isComposing ||
      key.keyCode === 229
    )
      return;
    event.preventDefault();
    this.handleSend();
  }

  canSubmitChatInput(): boolean {
    const text = this.inputText.trim();
    if (!text || this.cancelling() || this.reconcilingConversation())
      return false;
    if (!this.isStreaming())
      return !this.hasPendingSubmission && !this.loading();

    const command = classifyChatInterruptCommand(text);
    return (
      command === "mute" || (command === "stop" && this.activeRunId() !== null)
    );
  }

  async handleSend(): Promise<void> {
    const text = this.inputText.trim();
    if (!text || this.reconcilingConversation()) return;

    const interruptCommand = classifyChatInterruptCommand(text);
    if (interruptCommand) {
      this.inputText = "";
      this.controlNotice.set(null);

      if (interruptCommand === "mute") {
        const hasActiveAudio = ["playing", "buffering", "paused"].includes(
          this.audioQueue.state(),
        );
        this.stopSpeech();
        this.controlNotice.set(
          hasActiveAudio ? "หยุดเสียงของคำตอบนี้แล้ว" : "ไม่มีเสียงกำลังเล่น",
        );
        return;
      }

      if (this.isStreaming() && this.activeRunId()) {
        await this.cancelCurrentRun();
        return;
      }

      const hasActiveAudio = ["playing", "buffering", "paused"].includes(
        this.audioQueue.state(),
      );
      if (hasActiveAudio) {
        this.stopSpeech();
        this.controlNotice.set("หยุดเสียงแล้ว");
      } else if (this.isStreaming()) {
        this.controlNotice.set("กำลังเริ่มคำตอบ กรุณากดหยุดเมื่อเริ่มสตรีม");
      } else {
        this.controlNotice.set("ไม่มีคำตอบหรือเสียงกำลังทำงาน");
      }
      return;
    }

    if (
      this.hasPendingSubmission ||
      this.isStreaming() ||
      this.loading() ||
      this.reconcilingConversation()
    )
      return;

    if (new TextEncoder().encode(text).byteLength > MAX_MESSAGE_UTF8_BYTES) {
      this.error.set("ข้อความยาวเกิน 8 KiB กรุณาย่อข้อความแล้วส่งอีกครั้ง");
      return;
    }

    this.speechPlaybackIntent += 1;
    this.audioQueue.interrupt();

    this.error.set(null);
    this.controlNotice.set(null);
    this.runState.set(null);
    let conv = this.activeConversation();
    this.isStreaming.set(true);
    try {
      if (!conv) {
        conv = await this.chatApi.createConversation();
        this.activateConversation(conv);
        this.conversations.update((items) => [conv!, ...items]);
      }

      const userMessage: DisplayMessage = {
        id: `usr_${crypto.randomUUID()}`,
        role: "user",
        text,
        createdAt: new Date().toISOString(),
      };

      const assistantMessage: DisplayMessage = {
        id: `ast_${crypto.randomUUID()}`,
        role: "assistant",
        text: "",
        isStreaming: true,
        createdAt: new Date().toISOString(),
      };

      this.messages.update((list) => [...list, userMessage, assistantMessage]);
      this.isStreaming.set(true);
      this.scrollToBottom();

      const submittedAtMs = performance.now();
      const pendingSubmission: PendingSubmission = {
        conversationId: conv.id,
        text,
        enableAudio: this.runtimeConfig.systemAudioEnabled,
        idempotencyKey: `msg_${crypto.randomUUID()}`,
        assistantMessageId: assistantMessage.id,
        submittedAtMs,
        acceptanceUncertain: false,
      };
      this.pendingSubmission = pendingSubmission;
      this.pendingSubmissionAssistantId.set(assistantMessage.id);
      await this.sendPendingSubmission(pendingSubmission);
    } catch (err: unknown) {
      this.isStreaming.set(false);
      const errMsg = err instanceof Error ? err.message : String(err);
      this.error.set(errMsg);
      this.messages.update((list) =>
        list.map((m) =>
          m.role === "assistant" && m.isStreaming
            ? {
                ...m,
                text: m.text || `ส่งข้อความไม่สำเร็จ: ${errMsg}`,
                isStreaming: false,
              }
            : m,
        ),
      );
    }
  }

  async retrySubmission(assistantMessageId: string): Promise<void> {
    const pending = this.pendingSubmission;
    if (
      this.isStreaming() ||
      this.cancelling() ||
      !pending ||
      pending.assistantMessageId !== assistantMessageId ||
      pending.conversationId !== this.activeConversation()?.id
    ) {
      return;
    }

    this.error.set(null);
    this.controlNotice.set(null);
    this.isStreaming.set(true);
    this.messages.update((items) =>
      items.map((message) =>
        message.id === assistantMessageId
          ? {
              ...message,
              text: "กำลังยืนยันข้อความเดิมกับระบบ…",
              isStreaming: true,
              retrySubmission: false,
            }
          : message,
      ),
    );
    await this.sendPendingSubmission(pending);
  }

  private async sendPendingSubmission(
    pending: PendingSubmission,
  ): Promise<void> {
    try {
      const run = await this.chatApi.sendMessage(
        pending.conversationId,
        pending.text,
        pending.idempotencyKey,
        pending.enableAudio,
      );
      if (
        this.pendingSubmission !== pending ||
        this.activeConversation()?.id !== pending.conversationId
      ) {
        return;
      }

      this.pendingSubmission = undefined;
      this.pendingSubmissionAssistantId.set(null);
      // Match the System's first-message title only after acceptance. Keep an
      // existing title and never refresh/select a different conversation here.
      const conversation = this.activeConversation();
      if (conversation?.id === pending.conversationId && !conversation.title) {
        const titled = {
          ...conversation,
          title: pending.text.trim().slice(0, 80),
        };
        this.activeConversation.set(titled);
        this.conversations.update((items) =>
          items.map((item) => (item.id === titled.id ? titled : item)),
        );
      }
      if (this.inputText.trim() === pending.text) this.inputText = "";
      this.messages.update((items) =>
        items.map((message) =>
          message.id === pending.assistantMessageId
            ? {
                ...message,
                runId: run.runId,
                retrySubmission: false,
              }
            : message,
        ),
      );
      this.firstTextLatency.start(run.runId, pending.submittedAtMs);
      this.lastRunEventSequences.set(run.runId, 0);
      this.activeRunId.set(run.runId);
      this.runState.set(run.state);
      this.listenRunEvents(run.runId, pending.assistantMessageId);
    } catch (cause: unknown) {
      if (this.pendingSubmission !== pending) return;
      // A rejection of a retry cannot prove that an earlier lost response did
      // not follow acceptance. Retain that submission's key until replay succeeds.
      const definitelyRejected =
        cause instanceof ChatSubmissionRejectedError &&
        !pending.acceptanceUncertain;
      if (definitelyRejected) {
        this.pendingSubmission = undefined;
        this.pendingSubmissionAssistantId.set(null);
      } else {
        pending.acceptanceUncertain = true;
      }
      this.isStreaming.set(false);
      const errMsg = cause instanceof Error ? cause.message : String(cause);
      this.error.set(errMsg);
      this.messages.update((items) =>
        items.map((message) =>
          message.id === pending.assistantMessageId
            ? {
                ...message,
                text: `ส่งข้อความไม่สำเร็จ: ${errMsg}`,
                isStreaming: false,
                retrySubmission: !definitelyRejected,
              }
            : message,
        ),
      );
    }
  }

  private async resumeActiveRun(conversationId: string): Promise<void> {
    if (this.destroyed || this.isStreaming()) return;

    let activeRun;
    try {
      activeRun = await this.chatApi.getActiveRun(conversationId);
    } catch (cause) {
      if (!this.destroyed) {
        this.error.set(
          cause instanceof Error ? cause.message : "กำลัง run ต่อไม่สำเร็จ",
        );
      }
      return;
    }
    if (
      this.destroyed ||
      this.isStreaming() ||
      this.activeConversation()?.id !== conversationId
    ) {
      return;
    }
    if (!activeRun) {
      // Close the race where a run completed between the first message read
      // and the active-run lookup.
      await this.loadMessages(conversationId);
      await this.restoreLatestTerminalRunState(conversationId);
      return;
    }

    const existingAssistant = this.messages().find(
      (message) =>
        message.runId === activeRun.runId && message.role === "assistant",
    );
    const assistantMessageId =
      existingAssistant?.id ?? `ast_resume_${activeRun.runId}`;
    if (!existingAssistant) {
      this.messages.update((items) => [
        ...items,
        {
          id: assistantMessageId,
          runId: activeRun.runId,
          role: "assistant",
          text: "",
          isStreaming: true,
          createdAt: new Date().toISOString(),
        },
      ]);
    }

    const abort = new AbortController();
    this.resumeAbort = abort;
    this.lastRunEventSequences.set(
      activeRun.runId,
      Math.max(
        activeRun.lastEventSequence,
        this.lastRunEventSequences.get(activeRun.runId) ?? 0,
      ),
    );
    this.activeRunId.set(activeRun.runId);
    this.runState.set(activeRun.state);
    this.isStreaming.set(true);
    try {
      if (!existingAssistant) {
        await this.chatApi.replayRunEventsThrough(
          activeRun.runId,
          activeRun.lastEventSequence,
          (event) => {
            if (
              abort.signal.aborted ||
              !this.isCurrentRun(activeRun.runId, conversationId) ||
              event.runId !== activeRun.runId
            ) {
              return;
            }
            if (event.type === "run.state") {
              this.runState.set(event.data.state);
            } else if (event.type === "text.delta") {
              this.messages.update((items) =>
                items.map((message) =>
                  message.id === assistantMessageId
                    ? { ...message, text: message.text + event.data.text }
                    : message,
                ),
              );
              this.scrollToBottom();
            } else if (event.type === "text.final") {
              this.messages.update((items) =>
                items.map((message) =>
                  message.id === assistantMessageId
                    ? { ...message, text: event.data.text }
                    : message,
                ),
              );
            } else if (event.type === "run.error") {
              this.error.set(`ประมวลผลไม่สำเร็จ (${event.data.code})`);
            }
          },
          abort.signal,
        );
      }
      if (
        abort.signal.aborted ||
        this.destroyed ||
        this.activeConversation()?.id !== conversationId ||
        this.activeRunId() !== activeRun.runId
      ) {
        return;
      }
      this.resumeAbort = undefined;
      this.listenRunEvents(
        activeRun.runId,
        assistantMessageId,
        activeRun.lastEventSequence,
      );
    } catch (cause) {
      if (
        abort.signal.aborted ||
        !this.isCurrentRun(activeRun.runId, conversationId)
      ) {
        return;
      }
      this.isStreaming.set(false);
      this.activeRunId.set(null);
      this.messages.update((items) =>
        items.map((message) =>
          message.id === assistantMessageId
            ? { ...message, isStreaming: false }
            : message,
        ),
      );
      this.error.set(
        cause instanceof Error ? cause.message : "กำลัง run ต่อไม่สำเร็จ",
      );
    } finally {
      if (this.resumeAbort === abort) this.resumeAbort = undefined;
    }
  }

  private async restoreLatestTerminalRunState(
    conversationId: string,
  ): Promise<void> {
    const latestRunId = () =>
      [...this.messages()].reverse().find((message) => message.role === "user")
        ?.runId;
    const runId = latestRunId();
    const stillCurrent = () =>
      !this.destroyed &&
      !this.isStreaming() &&
      !this.activeRunId() &&
      !this.hasPendingSubmission &&
      this.activeConversation()?.id === conversationId &&
      latestRunId() === runId;
    if (!runId || !stillCurrent()) return;
    try {
      const status = await this.chatApi.getRunStatus(runId, conversationId);
      if (!stillCurrent()) return;
      if (["completed", "failed", "cancelled"].includes(status.state)) {
        this.runState.set(status.state);
      }
    } catch (cause) {
      if (!stillCurrent()) return;
      this.runState.set(null);
      this.error.set(
        cause instanceof Error ? cause.message : "ตรวจสถานะล่าสุดไม่สำเร็จ",
      );
    }
  }

  private listenRunEvents(
    runId: string,
    assistantMessageId: string,
    initialSequence = 0,
    reattachments = 0,
  ): void {
    const runConversationId = this.activeConversation()?.id;
    let lastSequence = Math.max(
      initialSequence,
      this.lastRunEventSequences.get(runId) ?? 0,
    );
    this.lastRunEventSequences.set(runId, lastSequence);
    this.stopStream = this.chatApi.streamEvents(
      runId,
      (event: StreamEvent) => {
        if (
          !this.isCurrentRun(runId, runConversationId) ||
          event.runId !== runId
        ) {
          return;
        }
        lastSequence = Math.max(lastSequence, event.seq);
        this.lastRunEventSequences.set(runId, lastSequence);
        if (event.type === "run.state") {
          this.runState.set(event.data.state);
        } else if (
          this.locallyStoppedStreamRuns.has(runId) &&
          event.type !== "audio.chunk" &&
          event.type !== "run.error"
        ) {
          return;
        } else if (event.type === "text.delta") {
          const delta = event.data.text;
          if (delta.length > 0)
            this.recordFirstTextLatency(runId, "text.delta");
          this.messages.update((list) =>
            list.map((m) =>
              m.id === assistantMessageId ? { ...m, text: m.text + delta } : m,
            ),
          );
          this.scrollToBottom();
        } else if (event.type === "text.final") {
          const fullText = event.data.text;
          if (fullText.length > 0)
            this.recordFirstTextLatency(runId, "text.final");
          this.messages.update((list) =>
            list.map((m) =>
              m.id === assistantMessageId
                ? { ...m, text: fullText, isStreaming: false }
                : m,
            ),
          );
        } else if (event.type === "behavior.intent") {
          this.characterEmotion.set(
            event.data.intent.primaryEmotion as Emotion,
          );
          if (event.data.intent.state === "speaking") {
            this.behavior.setState("speaking");
          }
        } else if (event.type === "audio.chunk") {
          this.enqueueStreamedAudio(
            runId,
            runConversationId,
            assistantMessageId,
            event.data,
          );
        } else if (event.type === "run.error") {
          this.error.set(`ประมวลผลไม่สำเร็จ (${event.data.code})`);
        }
      },
      async () => {
        if (!this.isCurrentRun(runId, runConversationId)) return;
        const locallyStopped = this.locallyStoppedStreamRuns.has(runId);
        await this.streamedAudioChains.get(runId);
        this.cleanupStreamAudioRun(runId);
        this.firstTextLatency.forget(runId);
        if (!this.isCurrentRun(runId, runConversationId)) return;
        this.isStreaming.set(false);
        this.activeRunId.set(null);
        this.messages.update((list) =>
          list.map((m) =>
            m.id === assistantMessageId ? { ...m, isStreaming: false } : m,
          ),
        );
        this.scrollToBottom();
        const conversationId = this.activeConversation()?.id;
        if (conversationId && !locallyStopped) {
          void this.loadMessages(conversationId);
        }
      },
      (error) => {
        void this.reconcileRunEventStreamError(
          runId,
          runConversationId,
          assistantMessageId,
          lastSequence,
          reattachments,
          error,
        );
      },
      initialSequence,
    );
  }

  private async reconcileRunEventStreamError(
    runId: string,
    conversationId: string | undefined,
    assistantMessageId: string,
    lastSequence: number,
    reattachments: number,
    error: Error,
  ): Promise<void> {
    if (!this.isCurrentRun(runId, conversationId) || !conversationId) return;

    this.stopStream?.();
    this.stopStream = undefined;

    try {
      const activeRun = await this.chatApi.getActiveRun(conversationId);
      if (!this.isCurrentRun(runId, conversationId)) return;

      if (!activeRun || activeRun.runId !== runId) {
        const locallyStopped = this.locallyStoppedStreamRuns.has(runId);
        this.firstTextLatency.forget(runId);
        this.cleanupStreamAudioRunAfterPending(runId);
        if (!locallyStopped) await this.loadMessages(conversationId);
        if (this.activeConversation()?.id !== conversationId) return;
        this.isStreaming.set(false);
        this.activeRunId.set(null);
        this.runState.set(null);
        if (activeRun) await this.resumeActiveRun(conversationId);
        else await this.restoreLatestTerminalRunState(conversationId);
        return;
      }

      this.runState.set(activeRun.state);
      if (reattachments < MAX_STREAM_REATTACHMENTS) {
        this.listenRunEvents(
          runId,
          assistantMessageId,
          lastSequence,
          reattachments + 1,
        );
        return;
      }
    } catch {
      // Keep the original stream error as the user-facing cause below.
    }

    if (!this.isCurrentRun(runId, conversationId)) return;
    this.firstTextLatency.forget(runId);
    this.cleanupStreamAudioRunAfterPending(runId);
    this.isStreaming.set(false);
    this.activeRunId.set(null);
    this.error.set(
      "การเชื่อมต่อขาด ยังยืนยันสถานะล่าสุดไม่ได้: " + error.message,
    );
    this.messages.update((list) =>
      list.map((message) =>
        message.id === assistantMessageId
          ? this.locallyStoppedStreamRuns.has(runId)
            ? { ...message, isStreaming: false }
            : {
                ...message,
                text: message.text
                  ? message.text +
                    "\n\nการเชื่อมต่อขาด โปรดลองโหลดบทสนทนาอีกครั้ง"
                  : "การเชื่อมต่อขาด โปรดลองโหลดบทสนทนาอีกครั้ง",
                isStreaming: false,
              }
          : message,
      ),
    );
  }

  async cancelCurrentRun(): Promise<void> {
    const runId = this.activeRunId();
    const runConversationId = this.activeConversation()?.id;
    if (!runId || this.cancelling()) return;
    this.cancelling.set(true);
    this.error.set(null);
    this.locallyStoppedStreamRuns.add(runId);
    this.firstTextLatency.forget(runId);
    this.mutedStreamAudioRuns.add(runId);
    this.speechPlaybackIntent += 1;
    this.audioQueue.interrupt();
    this.resumeAbort?.abort();
    this.resumeAbort = undefined;
    this.stopStream?.();
    this.stopStream = undefined;
    try {
      const result = await this.chatApi.cancelRun(runId);
      if (!this.isCurrentRun(runId, runConversationId)) {
        this.cleanupStreamAudioRunAfterPending(runId);
        return;
      }
      if (result.cancelled) {
        this.activeRunId.set(null);
        this.isStreaming.set(false);
        this.runState.set("cancelled");
        this.messages.update((items) =>
          items.map((message) =>
            message.isStreaming
              ? { ...message, text: "หยุดการตอบแล้ว", isStreaming: false }
              : message,
          ),
        );
        this.cleanupStreamAudioRunAfterPending(runId);
      } else {
        await this.reconcileUnconfirmedCancellation(
          runId,
          runConversationId,
          "หยุดการตอบไม่สำเร็จ แต่หยุดแสดงข้อความใหม่ไว้แล้ว",
        );
      }
    } catch (cause) {
      if (!this.isCurrentRun(runId, runConversationId)) {
        this.cleanupStreamAudioRunAfterPending(runId);
        return;
      }
      await this.reconcileUnconfirmedCancellation(
        runId,
        runConversationId,
        cause instanceof Error
          ? `ส่งคำสั่งหยุดไม่สำเร็จ: ${cause.message}`
          : "ส่งคำสั่งหยุดไม่สำเร็จ",
      );
    } finally {
      this.cancelling.set(false);
    }
  }

  private async reconcileUnconfirmedCancellation(
    runId: string,
    conversationId: string | undefined,
    message: string,
  ): Promise<void> {
    if (!this.isCurrentRun(runId, conversationId)) return;

    if (conversationId) {
      try {
        const activeRun = await this.chatApi.getActiveRun(conversationId);
        if (!this.isCurrentRun(runId, conversationId)) return;
        if (activeRun?.runId === runId) {
          this.runState.set(activeRun.state);
          const assistantMessage = this.messages().find(
            (item) => item.runId === runId && item.role === "assistant",
          );
          if (assistantMessage) {
            const lastSequence = Math.max(
              activeRun.lastEventSequence,
              this.lastRunEventSequences.get(runId) ?? 0,
            );
            this.lastRunEventSequences.set(runId, lastSequence);
            this.listenRunEvents(runId, assistantMessage.id, lastSequence);
            this.error.set(message);
            return;
          }
        }
      } catch (cause) {
        if (!this.isCurrentRun(runId, conversationId)) return;
        const assistantMessage = this.messages().find(
          (item) => item.runId === runId && item.role === "assistant",
        );
        if (assistantMessage) {
          this.listenRunEvents(
            runId,
            assistantMessage.id,
            this.lastRunEventSequences.get(runId) ?? 0,
          );
        }
        const detail = cause instanceof Error ? `: ${cause.message}` : "";
        this.error.set(`${message}; ตรวจสถานะ run ล่าสุดไม่ได้${detail}`);
        return;
      }
    }

    if (!this.isCurrentRun(runId, conversationId)) return;
    this.firstTextLatency.forget(runId);
    this.isStreaming.set(false);
    this.activeRunId.set(null);
    this.runState.set(null);
    this.messages.update((items) =>
      items.map((item) =>
        item.runId === runId ? { ...item, isStreaming: false } : item,
      ),
    );
    this.cleanupStreamAudioRunAfterPending(runId);
    this.error.set(message);
  }

  private isCurrentRun(
    runId: string,
    conversationId: string | undefined,
  ): boolean {
    return (
      !this.destroyed &&
      this.activeRunId() === runId &&
      this.activeConversation()?.id === conversationId
    );
  }

  private async createConversation(): Promise<void> {
    const created = await this.chatApi.createConversation();
    if (created.id !== this.activeConversation()?.id) {
      this.clearGeneratedSpeech();
      this.runState.set(null);
    }
    this.activateConversation(created);
    this.conversations.update((items) => [created, ...items]);
    this.messages.set([]);
  }

  hasSpeech(messageId: string): boolean {
    return this.speechMessageIds().has(messageId);
  }

  async createSpeech(message: DisplayMessage): Promise<void> {
    const conversationId = this.activeConversation()?.id;
    if (
      !this.runtimeConfig.systemAudioEnabled ||
      !conversationId ||
      message.role !== "assistant" ||
      message.isStreaming ||
      this.isMessageRunActive(message) ||
      this.generatingAudioFor()
    ) {
      return;
    }
    this.generatingAudioFor.set(message.id);
    const playbackIntent = ++this.speechPlaybackIntent;
    this.error.set(null);
    try {
      const generated = await this.chatApi.synthesizeMessageAudio(
        conversationId,
        message.id,
      );
      const stillVisible =
        !this.destroyed &&
        this.activeConversation()?.id === conversationId &&
        this.messages().some(
          (item) => item.id === message.id && item.role === "assistant",
        );
      if (!stillVisible) {
        await Promise.all(
          generated.map((item) =>
            this.chatApi.deleteAudio(item.audioId).catch(() => undefined),
          ),
        );
        return;
      }
      const items = generated.map((item) => ({
        ...item,
        url: URL.createObjectURL(item.blob),
      }));
      this.generatedSpeech.set(message.id, { conversationId, items });
      this.speechMessageIds.update((ids) => new Set([...ids, message.id]));
      if (playbackIntent === this.speechPlaybackIntent) {
        this.playSpeech(message.id);
      }
    } catch (cause) {
      if (!this.destroyed && this.activeConversation()?.id === conversationId) {
        this.error.set(
          cause instanceof Error ? cause.message : "สร้างเสียงไม่สำเร็จ",
        );
      }
    } finally {
      if (this.generatingAudioFor() === message.id) {
        this.generatingAudioFor.set(null);
      }
    }
  }

  playSpeech(messageId: string): void {
    const speech = this.generatedSpeech.get(messageId);
    if (!speech || speech.conversationId !== this.activeConversation()?.id)
      return;
    const message = this.messages().find((item) => item.id === messageId);
    if (message && this.isMessageRunActive(message)) return;
    const runId = this.streamedAudioRunByMessage.get(messageId);
    if (runId) this.mutedStreamAudioRuns.delete(runId);
    this.speechPlaybackIntent += 1;
    this.audioQueue.interrupt();
    for (const item of speech.items) {
      this.audioQueue.enqueue({
        id: item.audioId,
        url: item.url,
        durationMs: item.durationMs,
      });
    }
  }

  pauseSpeech(): void {
    this.audioQueue.pause();
  }

  resumeSpeech(): void {
    void this.audioQueue.play();
  }

  stopSpeech(): void {
    this.speechPlaybackIntent += 1;
    const runId = this.activeRunId();
    if (runId) this.mutedStreamAudioRuns.add(runId);
    this.audioQueue.interrupt();
  }

  private enqueueStreamedAudio(
    runId: string,
    runConversationId: string | undefined,
    assistantMessageId: string,
    chunk: Extract<StreamEvent, { type: "audio.chunk" }>["data"],
  ): void {
    let seen = this.streamedAudioChunkIds.get(runId);
    if (!seen) {
      seen = new Set<string>();
      this.streamedAudioChunkIds.set(runId, seen);
    }
    if (seen.has(chunk.chunkId)) return;
    seen.add(chunk.chunkId);
    this.streamedAudioRunByMessage.set(assistantMessageId, runId);

    // Fetch at most two audio objects ahead, but keep publication/playback in
    // the existing event order. A slow first download must not delay starting
    // the next sentence's encrypted download.
    const download = this.prefetchAudio(async () => {
      if (
        this.destroyed ||
        this.mutedStreamAudioRuns.has(runId) ||
        !runConversationId ||
        this.activeConversation()?.id !== runConversationId
      )
        return null;
      return this.chatApi.fetchAudioObject(chunk.audioObjectId);
    });
    const previous = this.streamedAudioChains.get(runId) ?? Promise.resolve();
    const next = previous
      .then(async () => {
        // Keep cancellation state until all prefetched work has settled, even
        // if a terminal event arrives in the same replay batch as the chunks.
        const fetched = await download;
        if (
          this.destroyed ||
          this.mutedStreamAudioRuns.has(runId) ||
          !runConversationId ||
          this.activeConversation()?.id !== runConversationId
        ) {
          await this.chatApi
            .deleteAudio(chunk.audioObjectId)
            .catch(() => undefined);
          return;
        }
        const conversationId = runConversationId;
        if (!fetched.ok) throw fetched.error;
        const blob = fetched.blob;
        if (!blob) return;
        if (
          this.destroyed ||
          this.mutedStreamAudioRuns.has(runId) ||
          this.activeConversation()?.id !== conversationId
        ) {
          await this.chatApi
            .deleteAudio(chunk.audioObjectId)
            .catch(() => undefined);
          return;
        }
        const url = URL.createObjectURL(blob);
        const item = {
          audioId: chunk.audioObjectId,
          blob,
          durationMs: chunk.durationMs,
          url,
        };
        const existing = this.generatedSpeech.get(assistantMessageId);
        const items =
          existing && existing.conversationId === conversationId
            ? [...existing.items, item]
            : [item];
        this.generatedSpeech.set(assistantMessageId, { conversationId, items });
        this.speechMessageIds.update(
          (ids) => new Set([...ids, assistantMessageId]),
        );
        this.audioQueue.enqueue({
          id: chunk.chunkId,
          url,
          durationMs: chunk.durationMs,
        });
      })
      .catch((cause: unknown) => {
        if (!this.destroyed && !this.mutedStreamAudioRuns.has(runId)) {
          this.error.set(
            cause instanceof Error
              ? `เล่นเสียงไม่ได้: ${cause.message}`
              : "เล่นเสียงไม่ได้",
          );
        }
      });
    this.streamedAudioChains.set(runId, next);
  }

  private prefetchAudio(
    operation: () => Promise<Blob | null>,
  ): Promise<{ ok: true; blob: Blob | null } | { ok: false; error: unknown }> {
    return new Promise((resolve) => {
      const start = () => {
        this.activeAudioDownloads += 1;
        void Promise.resolve()
          .then(operation)
          .then(
            (blob) => resolve({ ok: true, blob }),
            (error: unknown) => resolve({ ok: false, error }),
          )
          .finally(() => {
            this.activeAudioDownloads -= 1;
            this.waitingAudioDownloads.shift()?.();
          });
      };
      if (this.activeAudioDownloads < 2) start();
      else this.waitingAudioDownloads.push(start);
    });
  }

  private cleanupStreamAudioRun(runId: string): void {
    this.streamedAudioChains.delete(runId);
    this.streamedAudioChunkIds.delete(runId);
    this.mutedStreamAudioRuns.delete(runId);
    this.locallyStoppedStreamRuns.delete(runId);
    this.lastRunEventSequences.delete(runId);
  }

  private cleanupStreamAudioRunAfterPending(runId: string): void {
    const pending = this.streamedAudioChains.get(runId);
    if (pending) {
      void pending.finally(() => this.cleanupStreamAudioRun(runId));
      return;
    }
    this.cleanupStreamAudioRun(runId);
  }

  private recordFirstTextLatency(
    runId: string,
    source: FirstTextLatencySource,
  ): void {
    const durationMs = this.firstTextLatency.recordFirstText(
      runId,
      performance.now(),
    );
    if (durationMs === null || typeof window === "undefined") return;
    dispatchFirstTextLatency(window, runId, durationMs, source);
    console.info(
      "gf:chat-first-text-latency",
      JSON.stringify({ runId, durationMs: Math.round(durationMs), source }),
    );
  }

  private clearGeneratedSpeech(conversationId?: string): void {
    this.speechPlaybackIntent += 1;
    this.audioQueue.interrupt();
    const clearedIds: string[] = [];
    for (const [messageId, speech] of this.generatedSpeech) {
      if (conversationId && speech.conversationId !== conversationId) continue;
      for (const item of speech.items) {
        URL.revokeObjectURL(item.url);
        clearedIds.push(item.audioId);
      }
      this.generatedSpeech.delete(messageId);
      this.streamedAudioRunByMessage.delete(messageId);
    }
    if (conversationId) {
      this.speechMessageIds.update((ids) => {
        const next = new Set(ids);
        for (const messageId of ids) {
          if (!this.generatedSpeech.has(messageId)) next.delete(messageId);
        }
        return next;
      });
    } else {
      this.speechMessageIds.set(new Set());
    }
    void Promise.all(
      clearedIds.map((audioId) =>
        this.chatApi.deleteAudio(audioId).catch(() => undefined),
      ),
    );
  }

  private scrollToBottom(): void {
    setTimeout(() => {
      if (this.scrollContainer?.nativeElement) {
        this.scrollContainer.nativeElement.scrollTop =
          this.scrollContainer.nativeElement.scrollHeight;
      }
    }, 50);
  }
}
