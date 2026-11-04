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
  type ConversationItem,
  type StreamEvent,
} from "../core/chat-api.service";
import { BehaviorPlannerService } from "../character/behavior/behavior-planner.service";
import { CharacterStageComponent } from "../character/character-stage.component";
import type { Emotion } from "../character/character-controller.contract";
import { AudioQueueService } from "../audio/audio-queue.service";
import { speechChunks } from "../audio/device-speech.mjs";
import { memoryNoteFor } from "./memory-note.mjs";
import { DeviceSpeechService } from "../audio/device-speech.service";
import { classifyChatInterruptCommand } from "../core/chat-interrupt.mjs";
import type { SynthesizedMessageAudioItem } from "../core/chat-api.service";
import { RUNTIME_CONFIG } from "../core/runtime-config";
import { SparksIconComponent } from "../ui/sparks-icon.component";
import { SparksIllustrationComponent } from "../ui/sparks-illustration.component";
import { MobileViewportService } from "../ui/mobile-viewport.service";

interface DisplayMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt?: string;
  isStreaming?: boolean;
  /** System line from the Memory write receipt, never from model text. */
  memoryNote?: { ok: boolean; text: string };
}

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
            [disabled]="loading() || isStreaming()"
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
          [disabled]="loading() || isStreaming()"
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
            [disabled]="loading() || isStreaming()"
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
      <div class="chat-layout" [class.text-only]="!characterVisible()">
        <div class="chat-notices">
          @if (error()) {
            <ion-note color="danger" class="chat-error" role="alert">
              <app-sparks-illustration name="error" [size]="64" />
              <span>{{ error() }}</span>
            </ion-note>
          }
          @if (audioQueue.deviceSpeechError()) {
            <ion-note color="warning" class="chat-control-notice" role="status">
              {{ audioQueue.deviceSpeechError() }}
            </ion-note>
          }
          @if (controlNotice()) {
            <ion-note color="medium" class="chat-control-notice" role="status">
              {{ controlNotice() }}
            </ion-note>
          }
        </div>
        <div class="character-control">
          <ion-button
            size="small"
            fill="outline"
            [attr.aria-expanded]="characterVisible()"
            (click)="toggleCharacter()"
          >
            <app-sparks-icon
              [name]="
                characterVisible()
                  ? 'media/character-hide'
                  : 'media/character-show'
              "
            />
            {{ characterVisible() ? "ซ่อนตัวละคร" : "แสดงตัวละคร Live2D" }}
          </ion-button>
          @if (characterVisible()) {
            <app-character-stage
              [emotion]="characterEmotion()"
              [speaking]="audioQueue.state() === 'playing'"
            />
          }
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

                    @if (msg.memoryNote; as note) {
                      <div
                        class="memory-note"
                        [class.memory-note-failed]="!note.ok"
                        role="status"
                      >
                        {{ note.text }}
                      </div>
                    }
                    @if (msg.isStreaming) {
                      <div class="typing-indicator">
                        <span class="dot"></span>
                        <span class="dot"></span>
                        <span class="dot"></span>
                      </div>
                    }
                    @if (
                      audioEnabled &&
                      msg.role === "assistant" &&
                      !msg.isStreaming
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
                    } @else if (
                      deviceSpeech.enabled() &&
                      msg.role === "assistant" &&
                      !msg.isStreaming &&
                      msg.text
                    ) {
                      <div class="speech-controls">
                        <ion-button
                          size="small"
                          fill="outline"
                          (click)="speakOnDevice(msg.text)"
                        >
                          <app-sparks-icon name="media/speech-play" />เล่นเสียง
                        </ion-button>
                      </div>
                    }
                  </div>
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
            [attr.aria-describedby]="isStreaming() ? 'chat-input-hint' : null"
            placeholder="พิมพ์คุยกับ Sparks…"
            [disabled]="cancelling()"
          ></textarea>
          <div class="composer-actions" role="group" aria-label="ควบคุมข้อความ">
            @if (isStreaming()) {
              <ion-button
                class="send-button icon-send"
                color="danger"
                fill="outline"
                [attr.aria-label]="cancelling() ? 'กำลังหยุด' : 'หยุดการตอบ'"
                (click)="cancelCurrentRun()"
                [disabled]="cancelling() || !activeRunId()"
              >
                <app-sparks-icon name="chat/stop-response" /><span
                  class="composer-label"
                  >{{ cancelling() ? "กำลังหยุด…" : "หยุด" }}</span
                >
              </ion-button>
            }
            <ion-button
              class="send-button icon-send"
              color="primary"
              [attr.aria-label]="
                isStreaming() ? 'ส่งคำสั่งควบคุม' : 'ส่งข้อความ'
              "
              (click)="handleSend()"
              [disabled]="!canSubmitChatInput()"
            >
              <app-sparks-icon name="chat/send" /><span
                class="composer-label"
                >{{ isStreaming() ? "ควบคุม" : "ส่ง" }}</span
              >
            </ion-button>
          </div>
          @if (isStreaming()) {
            <small id="chat-input-hint" class="composer-hint"
              >ระหว่างตอบพิมพ์ ‘หยุด’ หรือ ‘ปิดเสียง’ แล้วกดส่งได้</small
            >
          }
          @if (
            audioQueue.state() === "playing" ||
            audioQueue.state() === "buffering" ||
            audioQueue.state() === "paused"
          ) {
            <div class="speech-bar" role="group" aria-label="ควบคุมเสียง">
              @if (audioQueue.state() === "paused") {
                <ion-button
                  size="small"
                  fill="outline"
                  (click)="resumeSpeech()"
                >
                  <app-sparks-icon name="media/speech-play" />เล่นต่อ
                </ion-button>
              } @else {
                <ion-button size="small" fill="outline" (click)="pauseSpeech()">
                  <app-sparks-icon name="media/speech-pause" />พักเสียง
                </ion-button>
              }
              <ion-button size="small" fill="clear" (click)="stopSpeech()">
                <app-sparks-icon name="media/mute-audio" />หยุดเสียง
              </ion-button>
            </div>
          }
        </div>
      </div>
    </ion-content>
  `,
  styles: [
    `
      .chat-content {
        --background: var(--aria-bg, #faf4f5);
      }
      .chat-layout {
        display: flex;
        flex-direction: column;
        height: 100%;
        min-height: 0;
        max-width: 800px;
        margin: 0 auto;
      }
      .chat-notices {
        flex: 0 0 auto;
        max-height: 25%;
        overflow-y: auto;
      }
      .chat-error {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 8px 16px;
        line-height: 1.6;
      }
      .chat-control-notice {
        display: block;
        padding: 4px 16px;
      }
      .memory-note {
        margin-top: 8px;
        padding: 4px 10px;
        border-radius: 999px;
        width: fit-content;
        max-width: 100%;
        overflow-wrap: anywhere;
        font-size: 0.82rem;
        color: var(--aria-ink, #1f1b23);
        background: var(--aria-blush, #f9e8ee);
        border: 1px solid var(--aria-line, #ecdce2);
      }
      .memory-note-failed {
        color: var(--aria-primary, #b5263a);
        background: var(--aria-surface, #fffcfb);
        border-color: var(--aria-primary, #b5263a);
      }
      .speech-controls {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 8px;
      }
      .speech-controls app-sparks-icon,
      .character-control app-sparks-icon {
        width: 18px;
        height: 18px;
        margin-inline-end: 6px;
      }
      .character-control {
        flex-shrink: 0;
        display: grid;
        justify-items: start;
        gap: 4px;
        padding: 4px 16px 0;
      }
      .messages-container {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        padding: 16px;
      }
      .messages-container:focus-visible {
        outline: 2px solid var(--aria-primary, #b5263a);
        outline-offset: -2px;
      }
      .status-art {
        object-fit: contain;
      }
      .center-loading {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 8px;
        height: 100%;
        color: var(--aria-muted, #75616c);
      }
      .empty-state {
        text-align: center;
        padding: 32px 16px;
        color: var(--aria-muted, #75616c);
      }
      .empty-state h2 {
        color: var(--aria-ink, #1f1b23);
      }
      .suggestions {
        display: flex;
        flex-direction: column;
        gap: 8px;
        align-items: center;
        margin-top: 16px;
      }
      .suggestion-chip {
        min-height: 44px;
        background: var(--aria-surface, #fffcfb);
        border: 1px solid var(--aria-line, #ecdce2);
        border-radius: 22px;
        padding: 8px 16px;
        font: inherit;
        font-size: 14px;
        color: var(--aria-ink, #1f1b23);
        cursor: pointer;
      }
      .suggestion-chip:hover {
        background: var(--aria-blush, #f9e8ee);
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
        overflow-wrap: anywhere;
      }
      .user-bubble {
        background: var(--aria-primary, #b5263a);
        color: #ffffff;
        border-bottom-right-radius: 5px;
      }
      .assistant-bubble {
        background: var(--aria-surface, #fffcfb);
        color: var(--aria-ink, #1f1b23);
        border-bottom-left-radius: 5px;
        border: 1px solid var(--aria-line, #ecdce2);
      }
      .role-badge {
        font-size: 11px;
        font-weight: 600;
        margin-bottom: 4px;
        opacity: 0.85;
      }
      .bubble-text {
        font-size: 15px;
        line-height: 1.7;
        white-space: pre-wrap;
      }
      .agenda-card {
        margin-top: 8px;
        padding: 10px;
        background: #fffbfc;
        border: 1px solid #e7c8d3;
        border-radius: 14px;
      }
      .agenda-header {
        font-weight: 600;
        font-size: 13px;
        color: var(--aria-ink, #1f1b23);
        margin-bottom: 6px;
      }
      .agenda-section {
        font-size: 13px;
        color: var(--aria-muted, #75616c);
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
        background: var(--aria-eye-pink, #d98ca7);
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
        flex-shrink: 0;
        display: flex;
        gap: 8px;
        padding: 12px;
        background: var(--aria-surface, #fffcfb);
        border-top: 1px solid var(--aria-line, #ecdce2);
      }
      .chat-input {
        flex: 1;
        min-width: 0;
        resize: vertical;
        min-height: 44px;
        max-height: 120px;
        border: 1px solid var(--aria-line, #ecdce2);
        border-radius: 14px;
        padding: 10px 14px;
        font: inherit;
        font-size: 16px;
        line-height: 1.5;
        outline: none;
      }
      .chat-input:focus {
        border-color: var(--aria-primary, #b5263a);
      }
      .send-button {
        --border-radius: 13px;
      }
      .send-button app-sparks-icon {
        width: 20px;
        height: 20px;
        margin-inline-end: 6px;
      }
      .composer-hint {
        color: var(--aria-muted, #75616c);
        font-size: 12px;
        line-height: 1.5;
      }
      .composer-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }
    `,
  ],
})
export class ChatPageComponent implements OnInit, OnDestroy {
  private readonly chatApi = inject(ChatApiService);
  private readonly behavior = inject(BehaviorPlannerService);
  private readonly runtimeConfig = inject(RUNTIME_CONFIG);
  readonly audioQueue = inject(AudioQueueService);
  readonly deviceSpeech = inject(DeviceSpeechService);
  private readonly viewport = inject(MobileViewportService);

  readonly loading = signal(false);
  readonly isStreaming = signal(false);
  readonly conversations = signal<ConversationItem[]>([]);
  readonly activeConversation = signal<ConversationItem | null>(null);
  readonly messages = signal<DisplayMessage[]>([]);
  // shortcut: chips last for this page session only; persist them server-side
  // if they must survive an app restart.
  private readonly memoryNotes = new Map<
    string,
    NonNullable<DisplayMessage["memoryNote"]>
  >();
  readonly error = signal<string | null>(null);
  readonly controlNotice = signal<string | null>(null);
  readonly activeRunId = signal<string | null>(null);
  readonly cancelling = signal(false);
  readonly speechMessageIds = signal<ReadonlySet<string>>(new Set());
  readonly generatingAudioFor = signal<string | null>(null);
  readonly characterVisible = signal(false);
  readonly characterEmotion = signal<Emotion>("neutral");

  inputText = "";
  private stopStream?: () => void;
  private destroyed = false;
  private readonly generatedSpeech = new Map<
    string,
    {
      conversationId: string;
      items: Array<SynthesizedMessageAudioItem & { url: string }>;
    }
  >();
  private readonly streamedAudioChains = new Map<string, Promise<void>>();
  private readonly streamedAudioChunkIds = new Map<string, Set<string>>();
  private readonly streamedAudioRunByMessage = new Map<string, string>();
  private readonly mutedStreamAudioRuns = new Set<string>();

  get audioEnabled(): boolean {
    return this.runtimeConfig.systemAudioEnabled;
  }

  @ViewChild("scrollContainer") scrollContainer?: ElementRef<HTMLDivElement>;

  async ngOnInit(): Promise<void> {
    await this.loadConversations();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.characterVisible.set(false);
    for (const runId of this.streamedAudioChains.keys()) {
      this.mutedStreamAudioRuns.add(runId);
    }
    if (this.stopStream) {
      this.stopStream();
    }
    this.clearGeneratedSpeech();
  }

  ionViewWillLeave(): void {
    // Release the optional WebGL model when Ionic keeps this route cached.
    this.characterVisible.set(false);
  }

  toggleCharacter(): void {
    this.characterVisible.update((visible) => !visible);
  }

  async loadConversations(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const list = await this.chatApi.listConversations();
      this.conversations.set(list);
      if (list.length > 0) {
        this.activeConversation.set(list[0]);
        await this.loadMessages(list[0].id);
      } else {
        await this.createConversation();
      }
    } catch (cause) {
      this.error.set(
        cause instanceof Error ? cause.message : "โหลดบทสนทนาไม่สำเร็จ",
      );
    } finally {
      this.loading.set(false);
    }
  }

  async startNewConversation(): Promise<void> {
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
    if (!conversation || this.isStreaming()) return;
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
      this.activeConversation.set(null);
      this.messages.set([]);
      if (remaining.length > 0) {
        this.activeConversation.set(remaining[0]);
        await this.loadMessages(remaining[0].id);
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
    if (!id || this.isStreaming()) return;
    const selected = this.conversations().find((item) => item.id === id);
    if (!selected) return;
    if (selected.id !== this.activeConversation()?.id) {
      this.clearGeneratedSpeech();
    }
    this.activeConversation.set(selected);
    this.error.set(null);
    await this.loadMessages(selected.id);
  }

  async loadMessages(conversationId: string): Promise<void> {
    try {
      const rawMessages = await this.chatApi.listMessages(conversationId);
      const displayMsgs: DisplayMessage[] = rawMessages.map((m, index) => {
        const previous = rawMessages[index - 1];
        const memoryNote =
          m.role === "assistant" && previous?.role === "user"
            ? this.memoryNotes.get(previous.id)
            : undefined;
        return {
          id: m.id,
          role: m.role,
          text: m.content,
          createdAt: m.createdAt,
          ...(memoryNote ? { memoryNote } : {}),
        };
      });
      this.messages.set(displayMsgs);
      this.error.set(null);
      this.scrollToBottom();
    } catch (cause) {
      this.messages.set([]);
      this.error.set(
        cause instanceof Error ? cause.message : "โหลดข้อความไม่สำเร็จ",
      );
    }
  }

  sendSuggestion(text: string): void {
    this.inputText = text;
    this.handleSend();
  }

  onEnter(event: Event): void {
    const key = event as KeyboardEvent;
    // Phones insert a newline; Shift+Enter and IME composition never send.
    if (
      this.viewport.mobile() ||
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
    if (!text || this.cancelling()) return false;
    if (!this.isStreaming()) return true;

    const command = classifyChatInterruptCommand(text);
    return (
      command === "mute" || (command === "stop" && this.activeRunId() !== null)
    );
  }

  async handleSend(): Promise<void> {
    const text = this.inputText.trim();
    if (!text) return;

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

    if (this.isStreaming()) return;

    this.audioQueue.interrupt();

    this.error.set(null);
    this.controlNotice.set(null);
    let conv = this.activeConversation();
    try {
      if (!conv) {
        conv = await this.chatApi.createConversation();
        this.activeConversation.set(conv);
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
      this.inputText = "";
      this.isStreaming.set(true);
      this.scrollToBottom();

      const run = await this.chatApi.sendMessage(conv.id, text);
      this.activeRunId.set(run.runId);
      this.listenRunEvents(run.runId, assistantMessage.id);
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

  private listenRunEvents(runId: string, assistantMessageId: string): void {
    const runConversationId = this.activeConversation()?.id;
    let runFailed = false;
    this.stopStream = this.chatApi.streamEvents(
      runId,
      (event: StreamEvent) => {
        if (event.type === "text.delta") {
          const delta = event.data.text;
          this.messages.update((list) =>
            list.map((m) =>
              m.id === assistantMessageId ? { ...m, text: m.text + delta } : m,
            ),
          );
          this.scrollToBottom();
        } else if (event.type === "text.final") {
          const fullText = event.data.text;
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
        } else if (event.type === "memory.candidate") {
          const memoryNote = memoryNoteFor(event.data);
          if (memoryNote) {
            // Keyed by the server user-message id so the line survives the
            // history reload that follows each run.
            for (const id of event.data.sourceMessageIds) {
              this.memoryNotes.set(id, memoryNote);
            }
            this.messages.update((list) =>
              list.map((m) =>
                m.id === assistantMessageId ? { ...m, memoryNote } : m,
              ),
            );
          }
        } else if (event.type === "run.error") {
          runFailed = true;
          this.error.set(`ประมวลผลไม่สำเร็จ (${event.data.code})`);
        }
      },
      async () => {
        await this.streamedAudioChains.get(runId);
        // Speak on device only when the server sent no audio for this run.
        const speakText =
          !runFailed &&
          !this.destroyed &&
          !this.mutedStreamAudioRuns.has(runId) &&
          !this.streamedAudioChunkIds.get(runId)?.size &&
          this.activeConversation()?.id === runConversationId
            ? this.messages().find((m) => m.id === assistantMessageId)?.text
            : undefined;
        this.cleanupStreamAudioRun(runId);
        if (speakText) this.speakOnDevice(speakText);
        this.isStreaming.set(false);
        this.activeRunId.set(null);
        this.messages.update((list) =>
          list.map((m) =>
            m.id === assistantMessageId ? { ...m, isStreaming: false } : m,
          ),
        );
        this.scrollToBottom();
        const conversationId = this.activeConversation()?.id;
        if (conversationId) void this.loadMessages(conversationId);
      },
      (error) => {
        void this.streamedAudioChains.get(runId)?.finally(() => {
          this.cleanupStreamAudioRun(runId);
        });
        this.isStreaming.set(false);
        this.activeRunId.set(null);
        this.error.set(error.message);
        this.messages.update((list) =>
          list.map((message) =>
            message.id === assistantMessageId
              ? {
                  ...message,
                  text: message.text
                    ? `${message.text}\n\nการเชื่อมต่อขาด โปรดลองโหลดบทสนทนาอีกครั้ง`
                    : "การเชื่อมต่อขาด โปรดลองโหลดบทสนทนาอีกครั้ง",
                  isStreaming: false,
                }
              : message,
          ),
        );
      },
    );
  }

  async cancelCurrentRun(): Promise<void> {
    const runId = this.activeRunId();
    if (!runId || this.cancelling()) return;
    this.cancelling.set(true);
    this.error.set(null);
    this.mutedStreamAudioRuns.add(runId);
    this.audioQueue.interrupt();
    try {
      const result = await this.chatApi.cancelRun(runId);
      this.stopStream?.();
      this.stopStream = undefined;
      this.activeRunId.set(null);
      this.isStreaming.set(false);
      if (result.cancelled) {
        this.messages.update((items) =>
          items.map((message) =>
            message.isStreaming
              ? { ...message, text: "หยุดการตอบแล้ว", isStreaming: false }
              : message,
          ),
        );
      } else {
        const conversationId = this.activeConversation()?.id;
        if (conversationId) await this.loadMessages(conversationId);
      }
    } catch (cause) {
      this.error.set(
        cause instanceof Error ? cause.message : "หยุดการตอบไม่สำเร็จ",
      );
    } finally {
      this.cancelling.set(false);
    }
  }

  private async createConversation(): Promise<void> {
    const created = await this.chatApi.createConversation();
    if (created.id !== this.activeConversation()?.id) {
      this.clearGeneratedSpeech();
    }
    this.activeConversation.set(created);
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
      this.generatingAudioFor()
    ) {
      return;
    }
    this.generatingAudioFor.set(message.id);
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
    const runId = this.streamedAudioRunByMessage.get(messageId);
    if (runId) this.mutedStreamAudioRuns.delete(runId);
    this.audioQueue.interrupt();
    for (const item of speech.items) {
      this.audioQueue.enqueue({
        id: item.audioId,
        url: item.url,
        durationMs: item.durationMs,
      });
    }
  }

  /** Read a reply aloud with on-device TTS when the user turned it on. */
  speakOnDevice(text: string): void {
    if (!this.deviceSpeech.enabled() || !this.deviceSpeech.supported) return;
    const chunks = speechChunks(text);
    if (chunks.length === 0) return;
    this.audioQueue.interrupt();
    const batch = crypto.randomUUID();
    chunks.forEach((chunk, index) => {
      this.audioQueue.enqueue({
        id: `device_${batch}_${index}`,
        url: "",
        deviceText: chunk,
      });
    });
  }

  pauseSpeech(): void {
    this.audioQueue.pause();
  }

  resumeSpeech(): void {
    void this.audioQueue.play();
  }

  stopSpeech(): void {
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

    const previous = this.streamedAudioChains.get(runId) ?? Promise.resolve();
    const next = previous
      .then(async () => {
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
        const blob = await this.chatApi.fetchAudioObject(chunk.audioObjectId);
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

  private cleanupStreamAudioRun(runId: string): void {
    this.streamedAudioChains.delete(runId);
    this.streamedAudioChunkIds.delete(runId);
    this.mutedStreamAudioRuns.delete(runId);
  }

  private clearGeneratedSpeech(conversationId?: string): void {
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
