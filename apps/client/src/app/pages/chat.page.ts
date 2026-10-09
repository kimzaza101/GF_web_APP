import {
  Component,
  type OnInit,
  type OnDestroy,
  inject,
  signal,
  computed,
  ElementRef,
  ViewChild,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import {
  IonButton,
  IonContent,
  IonHeader,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from "@ionic/angular";
import {
  ChatApiService,
  type ConversationItem,
  type MessageItem,
  type StreamEvent,
} from "../core/chat-api.service";
import { BehaviorPlannerService } from "../character/behavior/behavior-planner.service";

interface DisplayMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt?: string;
  isStreaming?: boolean;
  toolReceipt?: {
    tasks?: { title: string; priority: string; status: string }[];
    events?: { title: string; start_at: string; end_at?: string }[];
  };
}

@Component({
  selector: "app-chat-page",
  standalone: true,
  imports: [
    FormsModule,
    IonButton,
    IonContent,
    IonHeader,
    IonSpinner,
    IonTitle,
    IonToolbar,
  ],
  template: `
    <ion-header>
      <ion-toolbar color="primary">
        <ion-title>แชตกับเลขา AI</ion-title>
        <ion-button
          slot="end"
          fill="clear"
          color="light"
          (click)="startNewConversation()"
          [disabled]="loading() || isStreaming()"
        >
          + สนทนาใหม่
        </ion-button>
      </ion-toolbar>
    </ion-header>

    <ion-content class="chat-content">
      <div class="chat-layout">
        <!-- Message Feed -->
        <div class="messages-container" #scrollContainer>
          @if (loading() && messages().length === 0) {
            <div class="center-loading">
              <ion-spinner name="crescent"></ion-spinner>
              <p>กำลังโหลดบทสนทนา...</p>
            </div>
          } @else if (messages().length === 0) {
            <div class="empty-state">
              <div class="greeting-icon">💬</div>
              <h2>ยินดีต้อนรับครับ</h2>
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
                  <div class="bubble" [class.user-bubble]="msg.role === 'user'" [class.assistant-bubble]="msg.role === 'assistant'">
                    <div class="role-badge">
                      {{ msg.role === "user" ? "คุณ" : "เลขา AI" }}
                    </div>
                    <div class="bubble-text">{{ msg.text }}</div>

                    @if (msg.toolReceipt?.tasks || msg.toolReceipt?.events) {
                      <div class="agenda-card">
                        <div class="agenda-header">📅 กำหนดการวันนี้</div>
                        @if (msg.toolReceipt.tasks?.length) {
                          <div class="agenda-section">
                            <strong>งานที่ต้องทำ:</strong>
                            <ul>
                              @for (task of msg.toolReceipt.tasks; track task.title) {
                                <li>
                                  <span class="status-dot"></span>
                                  {{ task.title }} ({{ task.priority }})
                                </li>
                              }
                            </ul>
                          </div>
                        }
                        @if (msg.toolReceipt.events?.length) {
                          <div class="agenda-section">
                            <strong>นัดหมาย:</strong>
                            <ul>
                              @for (event of msg.toolReceipt.events; track event.title) {
                                <li>
                                  ⏰ {{ event.title }}
                                </li>
                              }
                            </ul>
                          </div>
                        }
                      </div>
                    }

                    @if (msg.isStreaming) {
                      <div class="typing-indicator">
                        <span class="dot"></span>
                        <span class="dot"></span>
                        <span class="dot"></span>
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
          <input
            type="text"
            class="chat-input"
            [(ngModel)]="inputText"
            (keydown.enter)="onEnter($event)"
            placeholder="พิมพ์ข้อความที่ต้องการคุย..."
            [disabled]="isStreaming()"
          />
          <ion-button
            class="send-button"
            color="primary"
            (click)="handleSend()"
            [disabled]="!inputText.trim() || isStreaming()"
          >
            ส่ง
          </ion-button>
        </div>
      </div>
    </ion-content>
  `,
  styles: [
    `
      .chat-content {
        --background: #f8fafc;
      }
      .chat-layout {
        display: flex;
        flex-direction: column;
        height: 100%;
        max-width: 800px;
        margin: 0 auto;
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
        border-left: 4px solid #2563eb;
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
        0%, 80%, 100% { opacity: 0.3; }
        40% { opacity: 1; }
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
    `,
  ],
})
export class ChatPageComponent implements OnInit, OnDestroy {
  private readonly chatApi = inject(ChatApiService);
  private readonly behavior = inject(BehaviorPlannerService);

  readonly loading = signal(false);
  readonly isStreaming = signal(false);
  readonly conversations = signal<ConversationItem[]>([]);
  readonly activeConversation = signal<ConversationItem | null>(null);
  readonly messages = signal<DisplayMessage[]>([]);

  inputText = "";
  private stopStream?: () => void;

  @ViewChild("scrollContainer") scrollContainer?: ElementRef<HTMLDivElement>;

  async ngOnInit(): Promise<void> {
    await this.loadConversations();
  }

  ngOnDestroy(): void {
    if (this.stopStream) {
      this.stopStream();
    }
  }

  async loadConversations(): Promise<void> {
    this.loading.set(true);
    try {
      const list = await this.chatApi.listConversations();
      this.conversations.set(list);
      if (list.length > 0) {
        this.activeConversation.set(list[0]);
        await this.loadMessages(list[0].id);
      } else {
        await this.startNewConversation();
      }
    } catch {
      // Create fresh conversation if none found
      await this.startNewConversation();
    } finally {
      this.loading.set(false);
    }
  }

  async startNewConversation(): Promise<void> {
    this.loading.set(true);
    try {
      const created = await this.chatApi.createConversation();
      this.activeConversation.set(created);
      this.messages.set([]);
    } catch (err) {
      console.error("Failed to create conversation:", err);
    } finally {
      this.loading.set(false);
    }
  }

  async loadMessages(conversationId: string): Promise<void> {
    try {
      const rawMessages = await this.chatApi.listMessages(conversationId);
      const displayMsgs: DisplayMessage[] = rawMessages.map((m) => ({
        id: m.id,
        role: m.role,
        text: m.text,
        createdAt: m.created_at,
      }));
      this.messages.set(displayMsgs);
      this.scrollToBottom();
    } catch (err) {
      console.error("Failed to load messages:", err);
    }
  }

  sendSuggestion(text: string): void {
    this.inputText = text;
    this.handleSend();
  }

  onEnter(event: Event): void {
    event.preventDefault();
    this.handleSend();
  }

  async handleSend(): Promise<void> {
    const text = this.inputText.trim();
    if (!text || this.isStreaming()) return;

    let conv = this.activeConversation();
    if (!conv) {
      conv = await this.chatApi.createConversation();
      this.activeConversation.set(conv);
    }

    const userMessage: DisplayMessage = {
      id: `usr_${Date.now()}`,
      role: "user",
      text,
      createdAt: new Date().toISOString(),
    };

    const assistantMessage: DisplayMessage = {
      id: `ast_${Date.now()}`,
      role: "assistant",
      text: "",
      isStreaming: true,
      createdAt: new Date().toISOString(),
    };

    this.messages.update((list) => [...list, userMessage, assistantMessage]);
    this.inputText = "";
    this.isStreaming.set(true);
    this.scrollToBottom();

    try {
      const run = await this.chatApi.sendMessage(conv.id, text);
      this.listenRunEvents(run.runId, assistantMessage.id);
    } catch (err: unknown) {
      this.isStreaming.set(false);
      const errMsg = err instanceof Error ? err.message : String(err);
      this.messages.update((list) =>
        list.map((m) =>
          m.id === assistantMessage.id
            ? { ...m, text: `เกิดข้อผิดพลาด: ${errMsg}`, isStreaming: false }
            : m,
        ),
      );
    }
  }

  private listenRunEvents(runId: string, assistantMessageId: string): void {
    this.stopStream = this.chatApi.streamEvents(
      runId,
      (event: StreamEvent) => {
        if (event.type === "text.delta") {
          const delta = (event.data?.["text"] as string) ?? "";
          this.messages.update((list) =>
            list.map((m) =>
              m.id === assistantMessageId
                ? { ...m, text: m.text + delta }
                : m,
            ),
          );
          this.scrollToBottom();
        } else if (event.type === "text.final") {
          const fullText = (event.data?.["text"] as string) ?? "";
          this.messages.update((list) =>
            list.map((m) =>
              m.id === assistantMessageId
                ? { ...m, text: fullText, isStreaming: false }
                : m,
            ),
          );
        } else if (event.type === "tool.receipt") {
          const receiptData = event.data?.["data"] as
            | { tasks?: any[]; events?: any[] }
            | undefined;
          if (receiptData) {
            this.messages.update((list) =>
              list.map((m) =>
                m.id === assistantMessageId
                  ? { ...m, toolReceipt: receiptData }
                  : m,
              ),
            );
          }
        } else if (event.type === "behavior.intent") {
          // Trigger behavior motion planning if emotion/motion hint is present
          this.behavior.setState("speaking");
        }
      },
      () => {
        this.isStreaming.set(false);
        this.messages.update((list) =>
          list.map((m) =>
            m.id === assistantMessageId ? { ...m, isStreaming: false } : m,
          ),
        );
        this.scrollToBottom();
      },
      (error) => {
        this.isStreaming.set(false);
        console.error("Stream error:", error);
      },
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
