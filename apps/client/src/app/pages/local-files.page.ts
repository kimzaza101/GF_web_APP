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
  IonItem,
  IonLabel,
  IonNote,
  IonTitle,
  IonToolbar,
} from "@ionic/angular";
import type { LocalFile } from "@secretary/contracts";
import { LocalFileApiService } from "../core/local-file-api.service";
import { RUNTIME_CONFIG } from "../core/runtime-config";
import { saveDownloadedFile } from "../core/save-downloaded-file";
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
    IonItem,
    IonLabel,
    IonNote,
    IonTitle,
    IonToolbar,
  ],
  template: `
    <ion-header>
      <ion-toolbar><ion-title>ไฟล์ในเครื่อง</ion-title></ion-toolbar>
    </ion-header>
    <ion-content>
      <main class="files-page">
        <h1 class="desktop-page-heading">ไฟล์ของฉัน</h1>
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
              @if (files.uploadProgress() !== null) {
                <progress
                  max="100"
                  [value]="uploadPercent()"
                  aria-label="ความคืบหน้าการส่งไฟล์แบบเข้ารหัส"
                ></progress>
                <p>กำลังส่งไฟล์แบบเข้ารหัส {{ uploadPercent() }}%</p>
              }
              @if (files.downloadProgress() !== null) {
                <progress
                  max="100"
                  [value]="downloadPercent()"
                  aria-label="ความคืบหน้าดาวน์โหลดไฟล์แบบเข้ารหัส"
                ></progress>
                <p role="status">กำลังดาวน์โหลดไฟล์ {{ downloadPercent() }}%</p>
              }
              <input
                #filePicker
                type="file"
                [disabled]="busy()"
                (change)="upload($event)"
                aria-label="เลือกไฟล์เพื่อจัดเก็บ"
              />
            </ion-card-content>
          </ion-card>

          <ion-card>
            <ion-card-header>
              <ion-card-title
                >ไฟล์ของฉัน ({{ files.files().length }})</ion-card-title
              >
            </ion-card-header>
            <ion-card-content>
              @for (file of files.files(); track file.id) {
                <ion-item lines="full">
                  <ion-label>
                    <h2>{{ file.file_name }}</h2>
                    <p>
                      {{ formatBytes(file.size_bytes) }} ·
                      {{ file.created_at | date: "medium" }} ·
                      {{ indexStatusLabel(file.index_status) }}
                    </p>
                  </ion-label>
                  @if (documentRagEnabled && file.index_status !== "indexed") {
                    <ion-button
                      slot="end"
                      fill="outline"
                      [disabled]="busy()"
                      (click)="index(file)"
                      >จัดทำดัชนี</ion-button
                    >
                  }
                  <ion-button
                    slot="end"
                    fill="outline"
                    [disabled]="busy()"
                    (click)="download(file)"
                    ><app-sparks-icon
                      name="memory/download"
                    />ดาวน์โหลด</ion-button
                  >
                  <ion-button
                    slot="end"
                    color="danger"
                    fill="clear"
                    [disabled]="busy()"
                    (click)="remove(file)"
                    ><app-sparks-icon name="actions/delete" />ลบ</ion-button
                  >
                </ion-item>
              } @empty {
                @if (!files.error()) {
                  <img
                    class="status-art"
                    src="assets/ui/illustrations/memo.jpg"
                    alt=""
                    width="100"
                    height="86"
                  />
                  <p>ยังไม่มีไฟล์</p>
                }
              }
            </ion-card-content>
          </ion-card>
        }
        @if (notice()) {
          <p role="status">{{ notice() }}</p>
        }
        @if (files.error()) {
          <ion-note color="danger" role="alert">{{ files.error() }}</ion-note>
          <ion-button fill="clear" (click)="refresh()"
            ><app-sparks-icon name="system/reconnect" />ลองอีกครั้ง</ion-button
          >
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
      ion-item h2 {
        overflow-wrap: anywhere;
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
  readonly notice = signal<string | null>(null);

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
    if (this.busy()) return;
    this.notice.set(null);
    this.busy.set(true);
    try {
      const blob = await this.files.download(file.id);
      const result = await saveDownloadedFile(blob, file.file_name);
      if (result !== "cancelled")
        this.notice.set(
          result === "saved" ? "บันทึกไฟล์แล้ว" : "เริ่มดาวน์โหลดไฟล์แล้ว",
        );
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

  uploadPercent(): number {
    return Math.round((this.files.uploadProgress() ?? 0) * 100);
  }

  downloadPercent(): number {
    return Math.round((this.files.downloadProgress() ?? 0) * 100);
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

  async refresh(): Promise<void> {
    try {
      await this.files.refresh();
    } catch {
      // The service keeps the visible error message.
    }
  }
}
