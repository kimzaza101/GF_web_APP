import { Component, type OnInit, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import {
  IonButton,
  IonContent,
  IonHeader,
  IonInput,
  IonSpinner,
  IonTextarea,
  IonTitle,
  IonToolbar,
} from "@ionic/angular";
import type { Note } from "@secretary/contracts";

import { NoteApiService } from "../core/note-api.service";
import { ProfileApiService } from "../core/profile-api.service";
import { formatInstant } from "../calendar/calendar-time.js";
import { SparksIconComponent } from "../ui/sparks-icon.component";
import { EditorSheetComponent } from "../ui/editor-sheet.component";

@Component({
  selector: "app-notes-page",
  standalone: true,
  imports: [
    SparksIconComponent,
    EditorSheetComponent,
    FormsModule,
    IonButton,
    IonContent,
    IonHeader,
    IonInput,
    IonSpinner,
    IonTextarea,
    IonTitle,
    IonToolbar,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>บันทึก</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <main class="notes-page">
        <section class="notes-heading">
          <div>
            <p class="eyebrow">บันทึกส่วนตัว</p>
            <h1>เก็บเรื่องที่อยากจำ</h1>
            <p class="intro">ค้นหาด้วยคำหรือวลีภาษาไทยได้จากชื่อและเนื้อหา</p>
          </div>
          <ion-button class="new-note" (click)="openCreateForm()"
            ><app-sparks-icon name="actions/add" />เขียนบันทึก</ion-button
          >
        </section>

        <form class="search-row" role="search" (ngSubmit)="searchNotes()">
          <label class="search-label" for="note-search">ค้นหาบันทึก</label>
          <div class="search-controls">
            <ion-input
              id="note-search"
              name="noteQuery"
              type="search"
              [(ngModel)]="query"
              maxlength="100"
              placeholder="เช่น ไอเดีย, ประชุม, ซื้อของ"
            />
            <ion-button
              type="submit"
              fill="outline"
              [disabled]="notesApi.loading()"
              ><app-sparks-icon name="actions/search" />ค้นหา</ion-button
            >
            @if (query.trim()) {
              <button
                class="clear-search"
                type="button"
                (click)="clearSearch()"
              >
                ล้าง
              </button>
            }
          </div>
        </form>

        @if (notesApi.error() || errorMessage()) {
          <p class="error-message" role="alert">
            {{ errorMessage() ?? notesApi.error() }}
          </p>
          <ion-button fill="clear" (click)="searchNotes(true)"
            ><app-sparks-icon name="system/reconnect" />ลองอีกครั้ง</ion-button
          >
        }

        @if (notesApi.loading() && notes().length === 0) {
          <div class="loading-state">
            <ion-spinner name="crescent" />
            <p>กำลังเปิดบันทึก</p>
          </div>
        } @else if (!notesApi.error() && notes().length === 0) {
          <section class="empty-state">
            <img
              class="status-art"
              src="assets/ui/illustrations/memo.jpg"
              alt=""
              width="100"
              height="86"
            />
            <h2>
              {{
                query.trim() ? "ไม่พบบันทึกที่ตรงกัน" : "เริ่มบันทึกเรื่องแรก"
              }}
            </h2>
            <p>
              {{
                query.trim()
                  ? "ลองค้นด้วยคำอื่น หรือเขียนบันทึกใหม่"
                  : "เก็บไอเดีย รายละเอียดนัดหมาย หรือเรื่องที่อยากกลับมาอ่าน"
              }}
            </p>
            @if (!query.trim()) {
              <ion-button fill="outline" (click)="openCreateForm()"
                >เขียนบันทึกแรก</ion-button
              >
            }
          </section>
        } @else {
          <section class="notes-list" aria-label="รายการบันทึก">
            @for (note of notes(); track note.id) {
              <article class="note-card">
                <header class="note-header">
                  <div>
                    <p class="note-date">
                      แก้ไขล่าสุด {{ formatUpdated(note.updated_at) }}
                    </p>
                    <h2>{{ note.title || "ไม่มีชื่อ" }}</h2>
                  </div>
                  <div class="note-actions">
                    <button
                      class="text-action"
                      type="button"
                      (click)="startEdit(note)"
                    >
                      <app-sparks-icon name="actions/edit" />แก้ไข
                    </button>
                    <button
                      class="text-action delete-action"
                      type="button"
                      (click)="deleteNote(note)"
                    >
                      <app-sparks-icon name="actions/delete" />ลบ
                    </button>
                  </div>
                </header>
                <div class="note-content">{{ note.content }}</div>
              </article>
            }
          </section>
          @if (notesApi.nextCursor()) {
            <ion-button
              class="load-more"
              expand="block"
              fill="outline"
              [disabled]="notesApi.loading()"
              (click)="loadMore()"
            >
              โหลดบันทึกเพิ่มเติม
            </ion-button>
          }
        }

        <app-editor-sheet
          [open]="showForm()"
          [busy]="notesApi.loading()"
          label="เพิ่มหรือแก้ไขบันทึก"
          (closed)="cancelForm()"
        >
          <section class="note-form-card" aria-labelledby="note-form-title">
            <div class="form-heading">
              <div>
                <p class="eyebrow">
                  {{ editingNoteId() ? "ปรับปรุงบันทึก" : "เขียนเก็บไว้" }}
                </p>
                <h2 id="note-form-title">
                  {{ editingNoteId() ? "แก้ไขบันทึก" : "บันทึกใหม่" }}
                </h2>
              </div>
              <button
                class="close-form"
                type="button"
                aria-label="ปิดแบบฟอร์ม"
                (click)="cancelForm()"
              >
                <app-sparks-icon name="actions/close" />
              </button>
            </div>
            <form (ngSubmit)="saveNote()">
              <label class="field-label" for="note-title"
                >ชื่อ (ไม่บังคับ)</label
              >
              <ion-input
                id="note-title"
                name="noteTitle"
                [(ngModel)]="formTitle"
                maxlength="200"
                placeholder="ตั้งชื่อให้หาเจอง่าย"
              />
              <label class="field-label" for="note-content">เนื้อหา</label>
              <ion-textarea
                id="note-content"
                name="noteContent"
                [(ngModel)]="formContent"
                rows="8"
                maxlength="20000"
                required
                placeholder="พิมพ์ข้อความหรือ Markdown ได้ที่นี่"
              />
              <p class="safe-render-note">
                แสดงเป็นข้อความธรรมดา จึงไม่ประมวลผล HTML ในเนื้อหา
              </p>
              @if (formError()) {
                <p class="error-message" role="alert">{{ formError() }}</p>
              }
              <div class="form-actions">
                <ion-button
                  type="submit"
                  [disabled]="notesApi.loading() || !formContent.trim()"
                >
                  {{ editingNoteId() ? "บันทึกการแก้ไข" : "บันทึก" }}
                </ion-button>
                <ion-button
                  type="button"
                  fill="clear"
                  color="medium"
                  (click)="cancelForm()"
                  >ยกเลิก</ion-button
                >
              </div>
            </form>
          </section>
        </app-editor-sheet>
      </main>
    </ion-content>
  `,
  styles: `
    :host {
      --ink: #1d3035;
      --muted: #69797a;
      --line: #dce4df;
      --paper: #fffefa;
      --teal: #117878;
      --coral: #c55c42;
      display: block;
    }
    ion-content {
      --background: #f3f6f1;
    }
    .notes-page {
      width: min(100% - 28px, 900px);
      margin: 0 auto;
      padding: 24px 0 48px;
      color: var(--ink);
    }
    .notes-heading {
      display: flex;
      align-items: end;
      justify-content: space-between;
      gap: 18px;
      margin: 4px 2px 22px;
    }
    h1,
    .note-card h2,
    .form-heading h2,
    .empty-state h2 {
      margin: 0;
      color: var(--ink);
      font-family: Georgia, "Noto Serif Thai", serif;
      font-weight: 600;
      letter-spacing: -0.025em;
    }
    h1 {
      font-size: clamp(1.8rem, 5vw, 2.65rem);
    }
    .intro {
      margin: 7px 0 0;
      color: var(--muted);
    }
    .eyebrow {
      margin: 0 0 7px;
      color: var(--teal);
      font-size: 0.72rem;
      font-weight: 700;
      letter-spacing: 0.11em;
      text-transform: uppercase;
    }
    .new-note {
      --background: var(--ink);
      --background-activated: #314a4e;
      --border-radius: 5px;
      --box-shadow: none;
      font-weight: 650;
    }
    .search-row {
      margin: 0 0 22px;
      padding: 14px 16px;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: #fbfcf8;
    }
    .search-label,
    .field-label {
      display: block;
      margin-bottom: 7px;
      color: #405254;
      font-size: 0.82rem;
      font-weight: 650;
    }
    .search-controls {
      display: flex;
      align-items: center;
      gap: 9px;
    }
    ion-input,
    ion-textarea {
      --background: white;
      --padding-start: 12px;
      --padding-end: 12px;
      border: 1px solid var(--line);
      border-radius: 5px;
    }
    .search-controls ion-input {
      flex: 1;
    }
    .clear-search,
    .text-action {
      border: 0;
      background: transparent;
      color: var(--teal);
      cursor: pointer;
      font: inherit;
      font-size: 0.82rem;
      font-weight: 650;
    }
    .delete-action {
      color: var(--coral);
    }
    .notes-list {
      display: grid;
      gap: 13px;
    }
    .note-card {
      position: relative;
      padding: 19px 22px 21px 25px;
      border: 1px solid var(--line);
      border-radius: 7px;
      background: var(--paper);
      box-shadow: 0 8px 22px #1d303508;
    }
    .note-card::before {
      position: absolute;
      top: 17px;
      bottom: 17px;
      left: 0;
      width: 3px;
      border-radius: 0 3px 3px 0;
      background: #8ebdb4;
      content: "";
    }
    .note-header,
    .form-heading {
      display: flex;
      align-items: start;
      justify-content: space-between;
      gap: 14px;
    }
    .note-date {
      margin: 0 0 5px;
      color: var(--muted);
      font-size: 0.72rem;
    }
    .note-card h2 {
      font-size: 1.23rem;
      line-height: 1.4;
      overflow-wrap: anywhere;
    }
    .note-actions {
      display: flex;
      flex: 0 0 auto;
      gap: 10px;
    }
    .note-content {
      margin-top: 13px;
      color: #3d5051;
      font-size: 0.94rem;
      line-height: 1.75;
      overflow-wrap: anywhere;
      white-space: pre-wrap;
    }
    .empty-state,
    .loading-state {
      display: grid;
      justify-items: center;
      gap: 9px;
      padding: 48px 18px;
      border: 1px dashed #c7d5ce;
      border-radius: 8px;
      color: var(--muted);
      text-align: center;
    }
    .empty-mark {
      color: var(--teal);
      font-size: 2rem;
    }
    .empty-state h2 {
      font-size: 1.3rem;
    }
    .empty-state p,
    .loading-state p {
      margin: 0 0 8px;
    }
    .loading-state {
      display: flex;
      justify-content: center;
    }
    .load-more {
      margin-top: 16px;
    }
    .note-form-card {
      margin-top: 20px;
      padding: 20px;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: var(--paper);
    }
    .form-heading {
      align-items: center;
      margin-bottom: 14px;
    }
    .form-heading h2 {
      font-size: 1.35rem;
    }
    .close-form {
      width: 36px;
      height: 36px;
      border: 1px solid var(--line);
      border-radius: 50%;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
      font-size: 1.5rem;
    }
    .field-label {
      margin: 14px 0 6px;
    }
    .safe-render-note {
      margin: 7px 0 0;
      color: var(--muted);
      font-size: 0.75rem;
    }
    .form-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      margin-top: 17px;
    }
    .error-message {
      margin: 12px 2px;
      color: #a4392b;
      font-size: 0.88rem;
    }
    .text-action:focus-visible,
    .clear-search:focus-visible,
    .close-form:focus-visible {
      outline: 3px solid #65b7b1;
      outline-offset: 2px;
    }
    @media (max-width: 560px) {
      .notes-page {
        width: min(100% - 20px, 520px);
        padding-top: 16px;
      }
      .notes-heading {
        align-items: center;
      }
      .intro {
        max-width: 32ch;
        font-size: 0.86rem;
      }
      .search-controls {
        flex-wrap: wrap;
      }
      .search-controls ion-input {
        flex-basis: 100%;
      }
      .note-card {
        padding: 17px 14px 18px 19px;
      }
      .note-actions {
        gap: 5px;
      }
    }
  `,
})
export class NotesPageComponent implements OnInit {
  readonly notesApi = inject(NoteApiService);
  private readonly profileApi = inject(ProfileApiService);
  readonly notes = this.notesApi.notes;
  readonly timeZone = signal("Asia/Bangkok");
  readonly showForm = signal(false);
  readonly editingNoteId = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);
  readonly formError = signal<string | null>(null);

  query = "";
  formTitle = "";
  formContent = "";
  private entered = false;
  ionViewWillEnter(): void {
    if (this.entered) void this.searchNotes();
    this.entered = true;
  }

  async ngOnInit(): Promise<void> {
    const notes = this.notesApi.loadNotes().catch(() => undefined);
    try {
      const profile = await this.profileApi.load();
      this.timeZone.set(profile.timezone);
    } catch {
      // Keep the default timezone for the date label if profile data is unavailable.
    }
    try {
      await notes;
    } catch {
      // The API service exposes the error to the page.
    }
  }

  async searchNotes(force = false): Promise<void> {
    try {
      await this.notesApi.loadNotes(this.query, 50, force);
    } catch {
      // The API service exposes the error to the page.
    }
  }

  async clearSearch(): Promise<void> {
    this.query = "";
    await this.searchNotes();
  }

  openCreateForm(): void {
    this.editingNoteId.set(null);
    this.formTitle = "";
    this.formContent = "";
    this.formError.set(null);
    this.showForm.set(true);
  }

  startEdit(note: Note): void {
    this.editingNoteId.set(note.id);
    this.formTitle = note.title ?? "";
    this.formContent = note.content;
    this.formError.set(null);
    this.showForm.set(true);
  }

  cancelForm(): void {
    this.showForm.set(false);
    this.editingNoteId.set(null);
    this.formError.set(null);
  }

  async saveNote(): Promise<void> {
    this.formError.set(null);
    const title = this.formTitle.trim() || null;
    const content = this.formContent.trim();
    if (!content) {
      this.formError.set("กรุณาเพิ่มเนื้อหาก่อนบันทึก");
      return;
    }
    try {
      const noteId = this.editingNoteId();
      if (noteId) {
        const current = this.notes().find((item) => item.id === noteId);
        await this.notesApi.update(noteId, {
          title,
          content,
          ...(current ? { expected_version: current.version } : {}),
        });
      } else {
        await this.notesApi.create({ title, content });
      }
      this.cancelForm();
    } catch (error) {
      this.formError.set(
        error instanceof Error ? error.message : "บันทึกข้อความไม่สำเร็จ",
      );
    }
  }

  async deleteNote(note: Note): Promise<void> {
    if (!confirm(`ลบบันทึก “${note.title || "ไม่มีชื่อ"}” หรือไม่?`)) return;
    this.errorMessage.set(null);
    try {
      await this.notesApi.delete(note.id);
    } catch (error) {
      this.errorMessage.set(
        error instanceof Error ? error.message : "ลบบันทึกไม่สำเร็จ",
      );
    }
  }

  async loadMore(): Promise<void> {
    try {
      await this.notesApi.loadMore();
    } catch {
      // The API service exposes the error to the page.
    }
  }

  formatUpdated(instant: string): string {
    return formatInstant(instant, this.timeZone(), {
      dateStyle: "medium",
      timeStyle: "short",
    });
  }
}
