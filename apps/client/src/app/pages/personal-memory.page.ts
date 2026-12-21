import { Component, inject, signal } from "@angular/core";
import { DatePipe } from "@angular/common";
import { FormsModule } from "@angular/forms";
import {
  IonBadge,
  IonButton,
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonCardTitle,
  IonContent,
  IonHeader,
  IonInput,
  IonItem,
  IonLabel,
  IonNote,
  IonSelect,
  IonSelectOption,
  IonTextarea,
  IonTitle,
  IonToggle,
  IonToolbar,
} from "@ionic/angular";
import type { PersonalMemory, PersonalMemoryKind } from "@secretary/contracts";
import { RUNTIME_CONFIG } from "../core/runtime-config";
import { PersonalMemoryApiService } from "../core/personal-memory-api.service";
import { SparksIconComponent } from "../ui/sparks-icon.component";

const MEMORY_KINDS: PersonalMemoryKind[] = [
  "preference",
  "profile_fact",
  "project",
  "habit",
  "schedule_pattern",
  "important_fact",
  "open_loop",
  "temporary_state",
];

@Component({
  selector: "app-personal-memory-page",
  standalone: true,
  imports: [
    SparksIconComponent,
    DatePipe,
    FormsModule,
    IonBadge,
    IonButton,
    IonCard,
    IonCardContent,
    IonCardHeader,
    IonCardTitle,
    IonContent,
    IonHeader,
    IonInput,
    IonItem,
    IonLabel,
    IonNote,
    IonSelect,
    IonSelectOption,
    IonTextarea,
    IonTitle,
    IonToggle,
    IonToolbar,
  ],
  template: `
    <ion-header>
      <ion-toolbar><ion-title>ความจำส่วนตัว</ion-title></ion-toolbar>
    </ion-header>
    <ion-content>
      <main class="memory-page">
        <h1 class="desktop-page-heading">ความจำ AI</h1>
        @if (!enabled) {
          <ion-card>
            <ion-card-header>
              <ion-card-title>ยังไม่เปิดใช้ Memory</ion-card-title>
            </ion-card-header>
            <ion-card-content>
              <p>
                Memory V1 ปิดไว้จนกว่าจะเปิดทั้ง client และ server
                หลังตรวจการเข้ารหัส การสำรอง และการกู้คืนข้อมูลในเครื่องแล้ว
              </p>
              <ion-note>
                ปุ่มด้านล่างใช้ตรวจหรือถอนความยินยอมเดิมได้
                การค้นคืนและบันทึกอัตโนมัติจะทำงานเมื่อ server เปิด feature
              </ion-note>
              @if (localBackend) {
                @if (memory.preferences(); as preferences) {
                  <ion-item>
                    <ion-label>ค้นคืน Memory</ion-label>
                    <ion-toggle
                      slot="end"
                      [checked]="preferences.search_enabled"
                      [disabled]="busy() || !preferences.search_enabled"
                      (ionChange)="
                        setMemoryPreference(
                          'search_enabled',
                          $event.detail.checked
                        )
                      "
                    />
                  </ion-item>
                  <ion-item>
                    <ion-label>บันทึกอัตโนมัติ</ion-label>
                    <ion-toggle
                      slot="end"
                      [checked]="preferences.automatic_capture_enabled"
                      [disabled]="
                        busy() || !preferences.automatic_capture_enabled
                      "
                      (ionChange)="
                        setMemoryPreference(
                          'automatic_capture_enabled',
                          $event.detail.checked
                        )
                      "
                    />
                  </ion-item>
                }
              }
            </ion-card-content>
          </ion-card>
        } @else {
          <ion-card>
            <ion-card-header>
              <ion-card-title>การใช้ Memory ในบทสนทนา</ion-card-title>
            </ion-card-header>
            <ion-card-content>
              <p>
                เลือกแยกได้ว่าจะค้น Memory ที่ยืนยันแล้ว หรือให้ระบบบันทึก
                UPDATE หรือ IGNORE ข้อมูลที่ผ่าน policy อัตโนมัติ
              </p>
              @if (memory.preferences(); as preferences) {
                <ion-item>
                  <ion-label>
                    <strong>ค้นคืน Memory</strong>
                    <p>ใช้รายการที่ยืนยันแล้วเป็นบริบทเมื่อเกี่ยวข้อง</p>
                  </ion-label>
                  <ion-toggle
                    slot="end"
                    [checked]="preferences.search_enabled"
                    [disabled]="
                      busy() ||
                      (!preferences.search_available &&
                        !preferences.search_enabled)
                    "
                    (ionChange)="
                      setMemoryPreference(
                        'search_enabled',
                        $event.detail.checked
                      )
                    "
                  />
                </ion-item>
                <ion-item>
                  <ion-label>
                    <strong>บันทึกอัตโนมัติ</strong>
                    <p>ระบบเลือก STORE, UPDATE หรือ IGNORE ตาม policy</p>
                  </ion-label>
                  <ion-toggle
                    slot="end"
                    [checked]="preferences.automatic_capture_enabled"
                    [disabled]="
                      busy() ||
                      (!preferences.automatic_capture_available &&
                        !preferences.automatic_capture_enabled)
                    "
                    (ionChange)="
                      setMemoryPreference(
                        'automatic_capture_enabled',
                        $event.detail.checked
                      )
                    "
                  />
                </ion-item>
                @if (!preferences.search_available) {
                  <ion-note>
                    การค้นคืนยังไม่พร้อมจากการตั้งค่าฝั่งเครื่อง
                  </ion-note>
                }
                @if (
                  preferences.search_available &&
                  !preferences.automatic_capture_available
                ) {
                  <ion-note>
                    การบันทึกอัตโนมัติยังไม่พร้อมจากการตั้งค่าฝั่งเครื่อง
                  </ion-note>
                }
              } @else {
                <ion-note>กำลังโหลดการตั้งค่า…</ion-note>
              }
            </ion-card-content>
          </ion-card>

          <ion-card>
            <ion-card-header>
              <ion-card-title>{{
                editing() ? "แก้ไขก่อนบันทึก" : "เสนอความจำใหม่"
              }}</ion-card-title>
            </ion-card-header>
            <ion-card-content>
              <p>รายการใหม่จะยังไม่ถูกใช้จนกว่าคุณจะตรวจและยืนยัน</p>
              <form (ngSubmit)="save()">
                <ion-item>
                  <ion-label position="stacked">ประเภท</ion-label>
                  <ion-select
                    [(ngModel)]="kind"
                    name="kind"
                    interface="popover"
                  >
                    @for (item of kinds; track item) {
                      <ion-select-option [value]="item">{{
                        kindLabel(item)
                      }}</ion-select-option>
                    }
                  </ion-select>
                </ion-item>
                <ion-item>
                  <ion-label position="stacked"
                    >หัวข้อ / คีย์ (ไม่บังคับ)</ion-label
                  >
                  <ion-input [(ngModel)]="key" name="key" maxlength="128" />
                </ion-item>
                <ion-item>
                  <ion-label position="stacked">ข้อความที่จะจำ</ion-label>
                  <ion-textarea
                    [(ngModel)]="value"
                    name="value"
                    maxlength="2048"
                    required
                  />
                </ion-item>
                <div class="actions">
                  @if (editing()) {
                    <ion-button
                      type="button"
                      fill="clear"
                      (click)="cancelEdit()"
                      >ยกเลิกแก้ไข</ion-button
                    >
                  }
                  <ion-button
                    type="submit"
                    [disabled]="busy() || !value.trim()"
                  >
                    {{
                      editing() ? "บันทึกฉบับที่ตรวจแล้ว" : "เพิ่มรายการรอตรวจ"
                    }}
                  </ion-button>
                </div>
              </form>
            </ion-card-content>
          </ion-card>

          <ion-card>
            <ion-card-header
              ><ion-card-title
                >รอตรวจ ({{ memory.candidates().length }})</ion-card-title
              ></ion-card-header
            >
            <ion-card-content>
              @for (candidate of memory.candidates(); track candidate.id) {
                <article class="memory-row">
                  <ion-badge color="warning">รอตรวจ</ion-badge>
                  <strong
                    >{{ kindLabel(candidate.kind) }}
                    @if (candidate.key) {
                      · {{ candidate.key }}
                    }
                  </strong>
                  <p>{{ candidate.value }}</p>
                  <small
                    >สร้าง {{ candidate.created_at | date: "medium" }}</small
                  >
                  <div class="actions">
                    <ion-button size="small" (click)="approve(candidate)"
                      ><app-sparks-icon
                        name="memory/remember"
                      />ยืนยันความหมายนี้</ion-button
                    >
                    <ion-button
                      size="small"
                      fill="outline"
                      (click)="edit(candidate)"
                      ><app-sparks-icon name="actions/edit" />แก้ไข</ion-button
                    >
                    <ion-button
                      size="small"
                      color="danger"
                      fill="clear"
                      (click)="reject(candidate)"
                      ><app-sparks-icon name="ai/reject" />ปฏิเสธ</ion-button
                    >
                  </div>
                </article>
              } @empty {
                <p>ไม่มีรายการรอตรวจ</p>
              }
            </ion-card-content>
          </ion-card>

          <ion-card>
            <ion-card-header
              ><ion-card-title
                >ความจำที่ใช้อยู่ ({{ memory.active().length }})</ion-card-title
              ></ion-card-header
            >
            <ion-card-content>
              @for (item of memory.active(); track item.id) {
                <article class="memory-row">
                  <ion-badge color="success">ใช้งาน</ion-badge>
                  <strong
                    >{{ kindLabel(item.kind) }}
                    @if (item.key) {
                      · {{ item.key }}
                    }
                  </strong>
                  <p>{{ item.value }}</p>
                  <small
                    >มีผลตั้งแต่ {{ item.valid_from | date: "medium" }}</small
                  >
                  <div class="actions">
                    <ion-button
                      size="small"
                      color="danger"
                      fill="clear"
                      (click)="remove(item)"
                      ><app-sparks-icon
                        name="memory/forget"
                      />ลบความจำนี้</ion-button
                    >
                  </div>
                </article>
              } @empty {
                @if (!memory.error()) {
                  <img
                    class="status-art"
                    src="assets/ui/illustrations/memo.jpg"
                    alt=""
                    width="100"
                    height="86"
                  />
                  <p>ยังไม่มีความจำที่ยืนยันแล้ว</p>
                }
              }
            </ion-card-content>
          </ion-card>
        }
        @if (memory.error()) {
          <ion-note color="danger" role="alert">{{ memory.error() }}</ion-note>
        }
      </main>
    </ion-content>
  `,
  styles: [
    `
      .memory-page {
        max-width: 760px;
        margin: 0 auto;
        padding: 12px;
      }
      .memory-row {
        border-bottom: 1px solid var(--ion-color-step-150);
        padding: 12px 0;
      }
      .memory-row:last-child {
        border-bottom: 0;
      }
      .memory-row p {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 10px;
      }
    `,
  ],
})
export class PersonalMemoryPageComponent {
  readonly memory = inject(PersonalMemoryApiService);
  private readonly config = inject(RUNTIME_CONFIG);
  readonly localBackend = this.config.systemDataBackend === "local";
  readonly enabled = this.config.systemMemoryEnabled && this.localBackend;
  readonly kinds = MEMORY_KINDS;
  readonly busy = signal(false);
  readonly editing = signal<string | null>(null);
  kind: PersonalMemoryKind = "important_fact";
  key = "";
  value = "";

  constructor() {
    if (this.localBackend) void this.refresh(this.enabled);
  }

  kindLabel(kind: PersonalMemoryKind): string {
    return {
      preference: "ความชอบ",
      profile_fact: "ข้อมูลส่วนตัว",
      project: "โครงการ",
      habit: "กิจวัตร",
      schedule_pattern: "รูปแบบตารางเวลา",
      important_fact: "ข้อเท็จจริงสำคัญ",
      open_loop: "เรื่องที่ยังค้าง",
      temporary_state: "สถานะชั่วคราว",
    }[kind];
  }

  async save(): Promise<void> {
    if (!this.enabled || !this.value.trim()) return;
    this.busy.set(true);
    try {
      const candidateId = this.editing();
      if (candidateId) {
        const candidate = this.memory
          .candidates()
          .find((item) => item.id === candidateId);
        if (!candidate)
          throw new Error("รายการรอตรวจหมดอายุหรือถูกเปลี่ยนแล้ว");
        await this.memory.review(candidateId, {
          action: "edit",
          expected_version: candidate.version,
          kind: this.kind,
          key: this.key.trim() || null,
          value: this.value,
          valid_from: new Date().toISOString(),
          valid_until: null,
          expires_at: null,
        });
        this.editing.set(null);
      } else {
        await this.memory.createCandidate({
          kind: this.kind,
          key: this.key.trim() || undefined,
          value: this.value,
        });
      }
      this.resetForm();
    } catch (error) {
      this.memory.error.set(
        error instanceof Error ? error.message : "บันทึกความจำไม่สำเร็จ",
      );
    } finally {
      this.busy.set(false);
    }
  }

  async approve(candidate: PersonalMemory): Promise<void> {
    await this.perform(() =>
      this.memory.review(candidate.id, {
        action: "approve",
        expected_version: candidate.version,
      }),
    );
  }

  edit(candidate: PersonalMemory): void {
    this.editing.set(candidate.id);
    this.kind = candidate.kind;
    this.key = candidate.key ?? "";
    this.value = candidate.value;
  }

  cancelEdit(): void {
    this.editing.set(null);
    this.resetForm();
  }

  async reject(candidate: PersonalMemory): Promise<void> {
    await this.perform(() =>
      this.memory.review(candidate.id, {
        action: "reject",
        expected_version: candidate.version,
      }),
    );
  }

  async remove(item: PersonalMemory): Promise<void> {
    await this.perform(() => this.memory.delete(item.id));
  }

  async setMemoryPreference(
    key: "search_enabled" | "automatic_capture_enabled",
    enabled: boolean,
  ): Promise<void> {
    await this.perform(() => this.memory.updatePreferences({ [key]: enabled }));
  }

  private async refresh(includeMemoryItems = true): Promise<void> {
    try {
      await this.memory.refresh("", includeMemoryItems);
    } catch (error) {
      this.memory.error.set(
        error instanceof Error ? error.message : "จัดการ Memory ไม่สำเร็จ",
      );
    }
  }

  private async perform(operation: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    try {
      await operation();
    } catch {
      // The service exposes a visible error message.
    } finally {
      this.busy.set(false);
    }
  }

  private resetForm(): void {
    this.kind = "important_fact";
    this.key = "";
    this.value = "";
  }
}
