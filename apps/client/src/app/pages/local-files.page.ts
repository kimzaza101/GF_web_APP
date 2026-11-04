import { DatePipe } from "@angular/common";
import { Component, inject, signal } from "@angular/core";
import {
  IonButton,
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonCardTitle,
  IonContent,
  IonHeader,
  IonNote,
  IonTitle,
  IonToolbar,
} from "@ionic/angular";
import type { LocalFile } from "@secretary/contracts";
import { LocalFileApiService } from "../core/local-file-api.service";
import { RUNTIME_CONFIG } from "../core/runtime-config";
import { SparksIconComponent } from "../ui/sparks-icon.component";

@Component({
  selector: "app-local-files-page",
  standalone: true,
  imports: [
    SparksIconComponent,
    DatePipe,
    IonButton,
    IonCard,
    IonCardContent,
    IonCardHeader,
    IonCardTitle,
    IonContent,
    IonHeader,
    IonNote,
    IonTitle,
    IonToolbar,
  ],
  template: `
    <ion-header>
      <ion-toolbar><ion-title>ไฟล์ของฉัน</ion-title></ion-toolbar>
    </ion-header>
    <ion-content>
      <main class="files-page">
        <h1 class="page-heading">ไฟล์ของฉัน</h1>
        @if (!enabled) {
          <ion-card>
            <ion-card-header>
              <ion-card-title>ยังไม่เปิดใช้ File Storage</ion-card-title>
            </ion-card-header>
            <ion-card-content>
              <p>
                ปิดไว้จนกว่าจะเลือก local System API
                และเปิดใช้ที่ฝั่งเซิร์ฟเวอร์หลังตรวจการเข้ารหัสกับการกู้คืนแล้ว
              </p>
            </ion-card-content>
          </ion-card>
        } @else {
          <ion-card>
            <ion-card-header>
              <ion-card-title>จัดเก็บไฟล์ส่วนตัว</ion-card-title>
            </ion-card-header>
            <ion-card-content>
              <p>
                ไฟล์อยู่ในฐานข้อมูล System ที่เข้ารหัส จำกัด 4 MiB ต่อไฟล์ และ
                128 MiB ต่อเจ้าของ รองรับข้อความ, Markdown, CSV, JSON, log และ
                PDF ที่มี text layer; PDF สแกนภาพยังไม่รองรับ OCR
              </p>
              <p>
                เมื่อเปิดใช้ Document RAG ระบบจะแบ่งเนื้อหาเป็นส่วนเพื่อค้นเฉพาะ
                ตอนถามเรื่องไฟล์ และแนบชื่อไฟล์กับเลขส่วนเป็นแหล่งอ้างอิง
              </p>
              <label class="file-picker" [class.is-busy]="busy()">
                <app-sparks-icon name="memory/upload" />
                <span>{{
                  busy() ? "กำลังทำงาน…" : "เลือกไฟล์เพื่ออัปโหลด"
                }}</span>
                <input
                  #filePicker
                  class="file-input"
                  type="file"
                  [disabled]="busy()"
                  (change)="upload($event)"
                  aria-label="เลือกไฟล์เพื่อจัดเก็บ"
                />
              </label>
              <p class="file-limit">สูงสุด 4 MiB ต่อไฟล์</p>
            </ion-card-content>
          </ion-card>

          <ion-card>
            <ion-card-header>
              <ion-card-title
                >ไฟล์ของฉัน ({{ files.files().length }})</ion-card-title
              >
            </ion-card-header>
            <ion-card-content>
              <!-- Actions sit below the name so long names keep the full row width on phones. -->
              <ul class="file-list">
                @for (file of files.files(); track file.id) {
                  <li class="file-row">
                    <div class="file-copy">
                      <app-sparks-icon name="memory/file-preview" />
                      <div>
                        <h2 class="file-name">{{ file.file_name }}</h2>
                        <p class="file-meta">
                          {{ formatBytes(file.size_bytes) }} ·
                          {{ file.created_at | date: "medium" }} ·
                          {{ indexStatusLabel(file.index_status) }}
                        </p>
                      </div>
                    </div>
                    <div
                      class="file-actions"
                      role="group"
                      [attr.aria-label]="'การทำงานกับไฟล์ ' + file.file_name"
                    >
                      @if (
                        documentRagEnabled && file.index_status !== "indexed"
                      ) {
                        <ion-button
                          size="small"
                          fill="outline"
                          [disabled]="busy()"
                          (click)="index(file)"
                          ><app-sparks-icon
                            name="ai/executing"
                          />จัดทำดัชนี</ion-button
                        >
                      }
                      <ion-button
                        size="small"
                        fill="outline"
                        [disabled]="busy()"
                        (click)="download(file)"
                        ><app-sparks-icon
                          name="memory/download"
                        />ดาวน์โหลด</ion-button
                      >
                      <ion-button
                        size="small"
                        color="danger"
                        fill="clear"
                        [disabled]="busy()"
                        (click)="remove(file)"
                        ><app-sparks-icon name="actions/delete" />ลบ</ion-button
                      >
                    </div>
                  </li>
                } @empty {
                  @if (!files.error()) {
                    <li class="file-empty">
                      <img
                        class="status-art"
                        src="assets/ui/illustrations/memo.jpg"
                        alt=""
                        width="100"
                        height="86"
                      />
                      <p>ยังไม่มีไฟล์</p>
                    </li>
                  }
                }
              </ul>
            </ion-card-content>
          </ion-card>
        }
        @if (files.error()) {
          <ion-note color="danger" role="alert">{{ files.error() }}</ion-note>
        }
      </main>
    </ion-content>
  `,
  styles: [
    `
      .files-page {
        max-width: 760px;
        margin: 0 auto;
        padding: 12px;
      }
      .file-list {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .file-row {
        display: grid;
        gap: 8px;
        padding: 12px 0;
        border-bottom: 1px solid var(--aria-line, #ecdce2);
      }
      .file-row:last-child {
        border-bottom: 0;
      }
      .file-copy {
        display: flex;
        align-items: flex-start;
        gap: 10px;
        min-width: 0;
      }
      .file-copy > div {
        flex: 1;
        min-width: 0;
      }
      .file-name {
        margin: 0;
        font-size: 15px;
        font-weight: 650;
        line-height: 1.5;
        overflow-wrap: anywhere;
      }
      .file-meta {
        margin: 2px 0 0;
        color: var(--aria-muted, #75616c);
        font-size: 13px;
      }
      .file-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        padding-inline-start: 34px;
      }
      .file-actions ion-button {
        margin: 0;
      }
      .file-actions app-sparks-icon {
        width: 18px;
        height: 18px;
        margin-inline-end: 6px;
      }
      .file-empty {
        text-align: center;
      }
      .file-picker {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-height: 46px;
        margin-top: 8px;
        padding: 10px 16px;
        border: 1px solid var(--aria-primary, #b5263a);
        border-radius: 13px;
        background: var(--aria-surface, #fffcfb);
        color: var(--aria-primary, #b5263a);
        font-weight: 700;
        cursor: pointer;
        transition: background 160ms ease-out;
      }
      .file-picker:hover {
        background: var(--aria-blush, #f9e8ee);
      }
      .file-picker:focus-within {
        outline: 2px solid var(--aria-primary, #b5263a);
        outline-offset: 3px;
      }
      .file-picker.is-busy {
        cursor: progress;
        border-color: #e6d3da;
        color: #7a5f6b;
      }
      /* The native control stays focusable and clickable but invisible. */
      .file-input {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        opacity: 0;
        cursor: inherit;
      }
      .file-limit {
        margin: 6px 0 0;
        font-size: 12px;
        color: var(--aria-muted, #75616c);
      }
      @media (min-width: 1024px) {
        /* Wide screens have room to keep actions beside the name. */
        .file-row {
          grid-template-columns: minmax(0, 1fr) auto;
          align-items: center;
        }
        .file-actions {
          padding-inline-start: 0;
          justify-content: flex-end;
        }
      }
    `,
  ],
})
export class LocalFilesPageComponent {
  readonly files = inject(LocalFileApiService);
  readonly config = inject(RUNTIME_CONFIG);
  readonly enabled =
    this.config.systemFileStorageEnabled &&
    this.config.systemDataBackend === "local";
  readonly documentRagEnabled =
    this.config.systemDocumentRagEnabled && this.enabled;
  readonly busy = signal(false);

  constructor() {
    if (this.enabled) void this.refresh();
  }

  async upload(event: Event): Promise<void> {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    const file = input.files?.[0];
    input.value = "";
    if (!file || !this.enabled) return;
    this.busy.set(true);
    try {
      await this.files.upload(file);
    } catch (error) {
      this.files.error.set(
        error instanceof Error ? error.message : "อัปโหลดไฟล์ไม่สำเร็จ",
      );
    } finally {
      this.busy.set(false);
    }
  }

  async download(file: LocalFile): Promise<void> {
    this.busy.set(true);
    try {
      const blob = await this.files.download(file.id);
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = file.file_name;
      anchor.rel = "noopener";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
    } catch (error) {
      this.files.error.set(
        error instanceof Error ? error.message : "ดาวน์โหลดไฟล์ไม่สำเร็จ",
      );
    } finally {
      this.busy.set(false);
    }
  }

  async index(file: LocalFile): Promise<void> {
    this.busy.set(true);
    try {
      await this.files.index(file.id);
    } catch (error) {
      this.files.error.set(
        error instanceof Error ? error.message : "จัดทำดัชนีไฟล์ไม่สำเร็จ",
      );
    } finally {
      this.busy.set(false);
    }
  }

  async remove(file: LocalFile): Promise<void> {
    if (
      !this.enabled ||
      !window.confirm(`ลบไฟล์ “${file.file_name}” จากเครื่องนี้หรือไม่?`)
    ) {
      return;
    }
    this.busy.set(true);
    try {
      await this.files.delete(file.id);
    } catch (error) {
      this.files.error.set(
        error instanceof Error ? error.message : "ลบไฟล์ไม่สำเร็จ",
      );
    } finally {
      this.busy.set(false);
    }
  }

  formatBytes(value: number): string {
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KiB`;
    return `${(value / (1024 * 1024)).toFixed(1)} MiB`;
  }

  indexStatusLabel(status: LocalFile["index_status"]): string {
    const labels: Record<LocalFile["index_status"], string> = {
      not_indexed: "ยังไม่ทำดัชนี",
      pending: "กำลังจัดทำดัชนี",
      indexed: "ค้นเนื้อหาได้",
      unsupported_type: "ชนิดไฟล์ไม่รองรับ",
      invalid_text: "อ่านข้อความไม่สำเร็จ",
      empty: "ไม่พบข้อความ",
      too_large: "เนื้อหาเกินขนาดที่กำหนด",
      owner_quota_reached: "พื้นที่ดัชนีเต็ม",
      extractor_unavailable: "ยังไม่มีตัวอ่าน PDF",
      failed: "ทำดัชนีไม่สำเร็จ",
    };
    return labels[status];
  }

  private async refresh(): Promise<void> {
    try {
      await this.files.refresh();
    } catch {
      // The service keeps the visible error message.
    }
  }
}
