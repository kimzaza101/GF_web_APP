import { Injectable, inject } from "@angular/core";
import { ApiClientService } from "./api-client.service";
import { AuthService } from "./auth.service";
import { RUNTIME_CONFIG } from "./runtime-config";

export interface ConversationItem {
  id: string;
  title: string;
  created_at?: string;
  updated_at?: string;
}

export interface MessageItem {
  id: string;
  role: "user" | "assistant";
  text: string;
  created_at?: string;
  toolReceipt?: unknown;
}

export interface RunSubmitResponse {
  runId: string;
  messageId: string;
  state: "accepted" | "running" | "completed" | "failed" | "cancelled";
  replayed: boolean;
}

export interface StreamEvent {
  contractVersion: string;
  runId: string;
  epoch: number;
  seq: number;
  type: string;
  data: Record<string, unknown>;
}

@Injectable({ providedIn: "root" })
export class ChatApiService {
  private readonly api = inject(ApiClientService);
  private readonly auth = inject(AuthService);
  private readonly config = inject(RUNTIME_CONFIG);

  async createConversation(): Promise<ConversationItem> {
    return this.api.request<ConversationItem>("conversations", {
      method: "POST",
      body: JSON.stringify({}),
    });
  }

  async listConversations(): Promise<ConversationItem[]> {
    return this.api.request<ConversationItem[]>("conversations", {
      method: "GET",
    });
  }

  async listMessages(conversationId: string): Promise<MessageItem[]> {
    return this.api.request<MessageItem[]>(`conversations/${conversationId}/messages`, {
      method: "GET",
    });
  }

  async sendMessage(conversationId: string, text: string): Promise<RunSubmitResponse> {
    const idempotencyKey = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    return this.api.request<RunSubmitResponse>(`conversations/${conversationId}/messages`, {
      method: "POST",
      headers: {
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({ text }),
    });
  }

  streamEvents(
    runId: string,
    onEvent: (event: StreamEvent) => void,
    onComplete: () => void,
    onError: (error: Error) => void,
  ): () => void {
    const abortController = new AbortController();

    void (async () => {
      try {
        const token = await this.auth.getAccessToken();
        const url = new URL(`runs/${runId}/events`, `${this.config.apiBaseUrl}/`);
        const headers: Record<string, string> = {};
        if (token) {
          headers["Authorization"] = `Bearer ${token}`;
        }

        const response = await fetch(url.toString(), {
          method: "GET",
          headers,
          signal: abortController.signal,
        });

        if (!response.ok || !response.body) {
          throw new Error(`SSE stream connection failed: HTTP ${response.status}`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            const trimmed = line.trim();
            if (trimmed.startsWith("data:")) {
              const jsonStr = trimmed.slice(5).trim();
              if (jsonStr) {
                try {
                  const event = JSON.parse(jsonStr) as StreamEvent;
                  onEvent(event);
                  if (event.type === "run.state") {
                    const state = event.data?.["state"];
                    if (state === "completed" || state === "failed" || state === "cancelled") {
                      onComplete();
                      return;
                    }
                  }
                } catch {
                  // Ignore parse error on heartbeats or malformed lines
                }
              }
            }
          }
        }
        onComplete();
      } catch (err: unknown) {
        if (!abortController.signal.aborted) {
          onError(err instanceof Error ? err : new Error(String(err)));
        }
      }
    })();

    return () => {
      abortController.abort();
    };
  }
}
