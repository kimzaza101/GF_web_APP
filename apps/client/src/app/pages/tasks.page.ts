import {
  Component,
  type OnInit,
  inject,
  signal,
  computed,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import {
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
  IonSegment,
  IonSegmentButton,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTextarea,
  IonTitle,
  IonToolbar,
} from "@ionic/angular";
import type { Task, TaskPriority } from "@secretary/contracts";

import { TaskApiService } from "../core/task-api.service";
import { ProfileApiService } from "../core/profile-api.service";
import { getDateKeyAt } from "../calendar/calendar-time";
import { SparksIconComponent } from "../ui/sparks-icon.component";
import { EditorSheetComponent } from "../ui/editor-sheet.component";
import { SparksIllustrationComponent } from "../ui/sparks-illustration.component";

@Component({
  selector: "app-tasks-page",
  standalone: true,
  imports: [
    SparksIllustrationComponent,
    SparksIconComponent,
    EditorSheetComponent,
    FormsModule,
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
    IonSegment,
    IonSegmentButton,
    IonSelect,
    IonSelectOption,
    IonSpinner,
    IonTextarea,
    IonTitle,
    IonToolbar,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>งานของฉัน</ion-title>
      </ion-toolbar>
      <ion-toolbar>
        <ion-segment
          [value]="selectedStatus()"
          (ionChange)="onFilterChange($event)"
        >
          <ion-segment-button value="all">
            <ion-label>ทั้งหมด</ion-label>
          </ion-segment-button>
          <ion-segment-button value="todo">
            <ion-label>ต้องทำ</ion-label>
          </ion-segment-button>
          <ion-segment-button value="doing">
            <ion-label>กำลังทำ</ion-label>
          </ion-segment-button>
          <ion-segment-button value="done">
            <ion-label>เสร็จแล้ว</ion-label>
          </ion-segment-button>
        </ion-segment>
      </ion-toolbar>
    </ion-header>

    <ion-content class="ion-padding">
      <div class="tasks-container">
        <!-- Action bar -->
        <div class="action-bar">
          <h1 class="mobile-page-title">งานของฉัน</h1>
          <ion-button expand="block" (click)="openCreateForm()">
            <app-sparks-icon name="actions/add" /> เพิ่มงานใหม่
          </ion-button>
        </div>
        <label class="task-search"
          ><app-sparks-icon name="actions/search" /><input
            type="search"
            aria-label="ค้นหางาน"
            placeholder="ค้นหางานของคุณ"
            [ngModel]="search()"
            (ngModelChange)="search.set($event)"
        /></label>
        <div class="task-filters" aria-label="กรองงาน">
          @for (filter of filters; track filter.key) {
            <button
              type="button"
              [class.selected]="selectedStatus() === filter.key"
              [attr.aria-pressed]="selectedStatus() === filter.key"
              (click)="selectedStatus.set(filter.key)"
            >
              {{ filter.label }}
            </button>
          }
        </div>
        <div class="task-progress">
          <span
            >ทำแล้ว {{ doneCount() }} จาก {{ tasks().length }} งาน{{
              taskApi.nextCursor() ? " (รายการที่โหลด)" : ""
            }}</span
          ><progress
            [value]="doneCount()"
            [max]="tasks().length || 1"
            aria-label="ความคืบหน้างาน"
          ></progress>
        </div>
        @if (taskApi.error() || errorMessage()) {
          <div class="error-retry" role="alert">
            <p>{{ errorMessage() || taskApi.error() }}</p>
            <ion-button fill="clear" (click)="reload()"
              ><app-sparks-icon
                name="system/reconnect"
              />ลองอีกครั้ง</ion-button
            >
          </div>
        }

        <!-- Create / Edit Form -->
        <app-editor-sheet
          [open]="showCreateForm() || !!editingTaskId()"
          [busy]="taskApi.loading()"
          label="เพิ่มหรือแก้ไขงาน"
          (closed)="cancelForm()"
        >
          <ion-card class="task-form-card">
            <ion-card-header>
              <ion-card-title>
                {{ editingTaskId() ? "แก้ไขงาน" : "สร้างงานใหม่" }}
              </ion-card-title>
            </ion-card-header>
            <ion-card-content>
              <form (ngSubmit)="submitForm()">
                <ion-item>
                  <ion-label position="stacked">ชื่องาน *</ion-label>
                  <ion-input
                    name="title"
                    [(ngModel)]="formTitle"
                    placeholder="เช่น ส่งรายงานสรุปประจำสัปดาห์"
                    required
                    maxlength="200"
                  />
                </ion-item>

                <ion-item>
                  <ion-label position="stacked">รายละเอียด</ion-label>
                  <ion-textarea
                    name="description"
                    [(ngModel)]="formDescription"
                    placeholder="รายละเอียดเพิ่มเติม (ไม่บังคับ)"
                    rows="3"
                    maxlength="5000"
                  />
                </ion-item>

                <ion-item>
                  <ion-label position="stacked">ความสำคัญ</ion-label>
                  <ion-select name="priority" [(ngModel)]="formPriority">
                    <ion-select-option value="low">ต่ำ (Low)</ion-select-option>
                    <ion-select-option value="medium"
                      >ปานกลาง (Medium)</ion-select-option
                    >
                    <ion-select-option value="high"
                      >สูง (High)</ion-select-option
                    >
                  </ion-select>
                </ion-item>

                <ion-item>
                  <ion-label position="stacked">กำหนดส่ง</ion-label>
                  <ion-select name="dueType" [(ngModel)]="formDueType">
                    <ion-select-option value="none">ไม่ระบุ</ion-select-option>
                    <ion-select-option value="date"
                      >กำหนดเฉพาะวัน (Date-only)</ion-select-option
                    >
                    <ion-select-option value="datetime"
                      >กำหนดวันและเวลา (Date & Time)</ion-select-option
                    >
                  </ion-select>
                </ion-item>

                @if (formDueType === "date") {
                  <ion-item>
                    <ion-label position="stacked">วันที่กำหนดส่ง</ion-label>
                    <ion-input
                      type="date"
                      name="dueDate"
                      [(ngModel)]="formDueDate"
                    />
                  </ion-item>
                }

                @if (formDueType === "datetime") {
                  <ion-item>
                    <ion-label position="stacked"
                      >วันและเวลาที่กำหนดส่ง</ion-label
                    >
                    <ion-input
                      type="datetime-local"
                      name="dueAt"
                      [(ngModel)]="formDueAt"
                    />
                  </ion-item>
                }

                @if (errorMessage()) {
                  <p class="error-text">{{ errorMessage() }}</p>
                }

                <div class="form-actions">
                  <ion-button
                    type="submit"
                    [disabled]="taskApi.loading() || !formTitle.trim()"
                  >
                    {{ editingTaskId() ? "บันทึกการแก้ไข" : "สร้างงาน" }}
                  </ion-button>
                  <ion-button
                    type="button"
                    fill="outline"
                    color="medium"
                    (click)="cancelForm()"
                  >
                    ยกเลิก
                  </ion-button>
                </div>
              </form>
            </ion-card-content>
          </ion-card>
        </app-editor-sheet>

        <!-- Loading spinner -->
        @if (taskApi.loading() && tasks().length === 0) {
          <div class="spinner-center">
            <app-sparks-illustration name="sync" [size]="96" />
            <ion-spinner name="crescent" />
            <p>กำลังโหลดรายการงาน...</p>
          </div>
        }

        <!-- Empty state -->
        @if (
          !taskApi.loading() && !taskApi.error() && filteredTasks().length === 0
        ) {
          <div class="empty-state">
            <img
              class="status-art"
              [src]="
                selectedStatus() === 'done'
                  ? 'assets/ui/illustrations/complete.jpg'
                  : 'assets/ui/illustrations/memo.jpg'
              "
              alt=""
              width="100"
              height="86"
            />
            <h3>ไม่มีงานในหมวดหมู่นี้</h3>
            <p>คุณสามารถกดปุ่ม "+ เพิ่มงานใหม่" เพื่อสร้างงาน</p>
          </div>
        }

        <!-- Task List -->
        @if (filteredTasks().length > 0) {
          <ul class="task-list" aria-label="รายการงาน">
            @for (task of filteredTasks(); track task.id) {
              <li class="task-row" [class.done-row]="task.status === 'done'">
                <button
                  class="task-check"
                  type="button"
                  role="checkbox"
                  [class.checked]="task.status === 'done'"
                  [attr.aria-checked]="task.status === 'done'"
                  [attr.aria-label]="
                    (task.status === 'done'
                      ? 'ทำเครื่องหมายว่ายังไม่เสร็จ: '
                      : 'ทำเครื่องหมายว่าเสร็จ: ') + task.title
                  "
                  [disabled]="changingTaskId() !== null"
                  (click)="toggleTaskComplete(task)"
                >
                  <span class="check-box" aria-hidden="true">
                    @if (changingTaskId() === task.id) {
                      <ion-spinner name="crescent" />
                    } @else if (task.status === "done") {
                      <svg viewBox="0 0 24 24">
                        <path d="M5 12.5 10 17 19 7.5" />
                      </svg>
                    }
                  </span>
                </button>
                <div class="task-body">
                  <h3 class="task-title">{{ task.title }}</h3>
                  @if (task.description) {
                    <p class="task-desc">{{ task.description }}</p>
                  }
                  <div class="task-meta">
                    <span
                      [class]="'pill pill-' + getPriorityTone(task.priority)"
                      ><app-sparks-icon
                        name="calendar-tasks/priority-flag"
                      />ความสำคัญ{{ getPriorityLabel(task.priority) }}</span
                    >
                    @if (task.status === "doing") {
                      <span class="pill pill-lavender">กำลังทำ</span>
                    }
                    @if (task.due_date) {
                      <span class="due-tag"
                        ><app-sparks-icon
                          name="navigation/calendar-inactive"
                        />{{ formatDueDate(task.due_date) }}</span
                      >
                    }
                    @if (task.due_at) {
                      <span class="due-tag"
                        ><app-sparks-icon name="calendar-tasks/clock" />{{
                          formatDateTime(task.due_at)
                        }}</span
                      >
                    }
                  </div>
                </div>
                <div class="task-row-actions">
                  <button
                    type="button"
                    class="row-icon-button"
                    [attr.aria-label]="'แก้ไขงาน: ' + task.title"
                    (click)="startEdit(task)"
                  >
                    <app-sparks-icon name="actions/edit" />
                  </button>
                  <button
                    type="button"
                    class="row-icon-button danger"
                    [attr.aria-label]="'ลบงาน: ' + task.title"
                    (click)="deleteTask(task.id)"
                  >
                    <app-sparks-icon name="actions/delete" />
                  </button>
                </div>
              </li>
            }
          </ul>
        }

        @if (taskApi.nextCursor()) {
          <ion-button
            expand="block"
            fill="outline"
            [disabled]="taskApi.loading()"
            (click)="loadMore()"
          >
            โหลดงานเพิ่มเติม
          </ion-button>
        }
      </div>
    </ion-content>
  `,
  styles: `
    .mobile-page-title {
      display: none;
    }
    .tasks-container {
      max-width: 720px;
      margin: 0 auto;
    }
    .action-bar {
      margin-bottom: 1rem;
    }
    .task-search {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 12px;
    }
    .task-search input {
      min-height: 44px;
      flex: 1;
      min-width: 0;
      padding: 8px;
    }
    .task-search input:focus {
      outline: none;
    }
    .task-search:focus-within {
      border-color: var(--aria-primary, #b5263a);
      box-shadow: 0 0 0 3px #b5263a1f;
    }
    .task-filters {
      display: none;
    }
    .task-progress {
      display: none;
    }
    .status-art {
      object-fit: contain;
    }
    .task-form-card {
      margin-bottom: 1.5rem;
      border: 1px solid var(--aria-line, #ecdce2);
    }
    .form-actions {
      display: flex;
      gap: 0.5rem;
      margin-top: 1rem;
    }
    .spinner-center,
    .empty-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      padding: 2.5rem 1rem;
      color: var(--aria-muted, #75616c);
    }
    .empty-state h3 {
      margin: 8px 0 4px;
      color: var(--aria-ink, #1f1b23);
      font-size: 16px;
    }
    .empty-state p {
      margin: 0;
      font-size: 13px;
    }
    .task-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 8px;
    }
    .task-row {
      display: flex;
      align-items: flex-start;
      gap: 4px;
      padding: 6px 4px 8px 2px;
      border: 1px solid var(--aria-line, #ecdce2);
      border-radius: 16px;
      background: #fff;
      transition: border-color 160ms ease-out;
    }
    .task-row:hover {
      border-color: #e2c6d0;
    }
    .task-check {
      display: grid;
      place-items: center;
      flex: 0 0 auto;
      width: 44px;
      height: 44px;
      border: 0;
      padding: 0;
      background: transparent;
      cursor: pointer;
    }
    .task-check:disabled {
      cursor: progress;
    }
    .check-box {
      display: grid;
      place-items: center;
      width: 24px;
      height: 24px;
      border: 1.5px solid #dfc2c9;
      border-radius: 8px;
      background: #fff;
      transition:
        background 160ms ease-out,
        border-color 160ms ease-out;
    }
    .task-check:hover .check-box {
      border-color: var(--aria-primary, #b5263a);
    }
    .task-check.checked .check-box {
      background: var(--aria-primary, #b5263a);
      border-color: var(--aria-primary, #b5263a);
    }
    .check-box svg {
      width: 16px;
      height: 16px;
      fill: none;
      stroke: #fff;
      stroke-width: 2.6;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .check-box ion-spinner {
      width: 16px;
      height: 16px;
      color: var(--aria-primary, #b5263a);
    }
    .task-body {
      flex: 1;
      min-width: 0;
      padding-top: 10px;
    }
    .task-title {
      margin: 0;
      font-size: 15px;
      font-weight: 700;
      line-height: 1.5;
      color: var(--aria-ink, #1f1b23);
      overflow-wrap: anywhere;
    }
    .done-row .task-title {
      text-decoration: line-through;
      text-decoration-color: #c9a9b4;
      color: var(--aria-muted, #75616c);
    }
    .task-desc {
      margin: 2px 0 0;
      font-size: 13px;
      line-height: 1.6;
      color: var(--aria-muted, #75616c);
      white-space: pre-line;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .task-meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 10px;
      margin-top: 8px;
    }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 8px;
      border-radius: 8px;
      font-size: 12px;
      line-height: 1.5;
      white-space: nowrap;
    }
    .pill app-sparks-icon {
      width: 14px;
      height: 14px;
    }
    .pill-red {
      background: #fbe3e8;
      color: #a62136;
    }
    .pill-gold {
      background: #f8efe0;
      color: #7d5a2b;
    }
    .pill-teal {
      background: #e3f5f2;
      color: #3d7568;
    }
    .pill-lavender {
      background: #efecf6;
      color: #5c5a7a;
    }
    .due-tag {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 12px;
      color: var(--aria-muted, #75616c);
    }
    .due-tag app-sparks-icon {
      width: 15px;
      height: 15px;
    }
    .task-row-actions {
      display: flex;
      flex: 0 0 auto;
    }
    .row-icon-button {
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      border: 0;
      border-radius: 12px;
      background: transparent;
      cursor: pointer;
    }
    .row-icon-button app-sparks-icon {
      width: 20px;
      height: 20px;
    }
    .row-icon-button:hover {
      background: var(--aria-blush, #f9e8ee);
    }
    .error-text {
      color: var(--ion-color-danger);
      font-size: 0.85rem;
      margin-top: 0.5rem;
    }
    @media (max-width: 1023px) {
      .mobile-page-title {
        display: block;
      }
    }
  `,
})
export class TasksPageComponent implements OnInit {
  readonly taskApi = inject(TaskApiService);
  private readonly profileApi = inject(ProfileApiService);
  readonly search = signal("");
  readonly changingTaskId = signal<string | null>(null);
  readonly doneCount = computed(
    () => this.tasks().filter((t) => t.status === "done").length,
  );
  readonly filters = [
    { key: "all", label: "ทั้งหมด" },
    { key: "today", label: "วันนี้" },
    { key: "open", label: "ยังไม่เสร็จ" },
    { key: "doing", label: "กำลังทำ" },
    { key: "done", label: "เสร็จแล้ว" },
  ];
  readonly todayKey = signal(getDateKeyAt(new Date(), "Asia/Bangkok"));

  readonly tasks = this.taskApi.tasks;
  readonly selectedStatus = signal<string>("all");
  readonly showCreateForm = signal<boolean>(false);
  readonly editingTaskId = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);

  formTitle = "";
  formDescription = "";
  formPriority: TaskPriority = "medium";
  formDueType: "none" | "date" | "datetime" = "none";
  formDueDate = "";
  formDueAt = "";

  readonly filteredTasks = computed(() => {
    const list = this.tasks();
    const filter = this.selectedStatus();
    const zone = this.profileApi.profile()?.timezone || "Asia/Bangkok";
    const query = this.search().trim().toLocaleLowerCase("th-TH");
    return list.filter(
      (t) =>
        (filter === "all" ||
          (filter === "today"
            ? t.due_date === this.todayKey() ||
              (t.due_at &&
                getDateKeyAt(new Date(t.due_at), zone) === this.todayKey())
            : filter === "open"
              ? t.status !== "done"
              : t.status === filter)) &&
        (!query ||
          `${t.title} ${t.description || ""}`
            .toLocaleLowerCase("th-TH")
            .includes(query)),
    );
  });

  async ngOnInit(): Promise<void> {
    const tasks = this.reload();
    await this.profileApi.load().catch(() => undefined);
    this.todayKey.set(
      getDateKeyAt(
        new Date(),
        this.profileApi.profile()?.timezone || "Asia/Bangkok",
      ),
    );
    await tasks;
  }

  async reload(): Promise<void> {
    this.errorMessage.set(null);
    try {
      await this.taskApi.loadTasks();
    } catch {
      // Handled in service error signal
    }
  }

  onFilterChange(event: CustomEvent): void {
    const val = event.detail.value ?? "all";
    this.selectedStatus.set(String(val));
  }

  async toggleTaskComplete(task: Task): Promise<void> {
    if (this.changingTaskId()) return;
    this.changingTaskId.set(task.id);
    this.errorMessage.set(null);
    try {
      if (task.status === "done") {
        await this.taskApi.reopenTask(task.id);
      } else {
        await this.taskApi.completeTask(task.id);
      }
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : "เปลี่ยนสถานะงานไม่สำเร็จ",
      );
    } finally {
      this.changingTaskId.set(null);
    }
  }

  openCreateForm(): void {
    this.cancelForm();
    this.showCreateForm.set(true);
  }

  startEdit(task: Task): void {
    this.editingTaskId.set(task.id);
    this.formTitle = task.title;
    this.formDescription = task.description ?? "";
    this.formPriority = task.priority;
    if (task.due_date) {
      this.formDueType = "date";
      this.formDueDate = task.due_date;
      this.formDueAt = "";
    } else if (task.due_at) {
      this.formDueType = "datetime";
      this.formDueAt = this.formatForInput(task.due_at);
      this.formDueDate = "";
    } else {
      this.formDueType = "none";
      this.formDueDate = "";
      this.formDueAt = "";
    }
    this.showCreateForm.set(false);
  }

  cancelForm(): void {
    this.showCreateForm.set(false);
    this.editingTaskId.set(null);
    this.resetFormFields();
    this.errorMessage.set(null);
  }

  async submitForm(): Promise<void> {
    const title = this.formTitle.trim();
    if (!title) {
      this.errorMessage.set("กรุณาระบุชื่องาน");
      return;
    }

    const payload: {
      title: string;
      description?: string | null;
      priority: TaskPriority;
      due_date?: string | null;
      due_at?: string | null;
      expected_version?: number;
    } = {
      title,
      description: this.formDescription.trim() || null,
      priority: this.formPriority,
    };

    if (this.formDueType === "date" && this.formDueDate) {
      payload.due_date = this.formDueDate;
      payload.due_at = null;
    } else if (this.formDueType === "datetime" && this.formDueAt) {
      payload.due_at = new Date(this.formDueAt).toISOString();
      payload.due_date = null;
    } else {
      payload.due_date = null;
      payload.due_at = null;
    }

    try {
      const editId = this.editingTaskId();
      if (editId) {
        const current = this.tasks().find((task) => task.id === editId);
        await this.taskApi.updateTask(editId, {
          ...payload,
          ...(current ? { expected_version: current.version } : {}),
        });
      } else {
        await this.taskApi.createTask(payload);
      }
      this.cancelForm();
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : "บันทึกข้อมูลไม่สำเร็จ",
      );
    }
  }

  async deleteTask(id: string): Promise<void> {
    if (!confirm("คุณแน่ใจหรือไม่ว่าต้องการลบงานนี้?")) return;
    try {
      await this.taskApi.deleteTask(id);
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : "ลบงานไม่สำเร็จ",
      );
    }
  }

  async loadMore(): Promise<void> {
    try {
      await this.taskApi.loadMoreTasks();
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : "โหลดงานเพิ่มเติมไม่สำเร็จ",
      );
    }
  }

  getPriorityTone(priority: TaskPriority): string {
    switch (priority) {
      case "high":
        return "red";
      case "medium":
        return "gold";
      case "low":
        return "teal";
    }
  }

  getPriorityLabel(priority: TaskPriority): string {
    switch (priority) {
      case "high":
        return "สูง";
      case "medium":
        return "กลาง";
      case "low":
        return "ต่ำ";
    }
  }

  formatDueDate(dateKey: string): string {
    if (dateKey === this.todayKey()) return "วันนี้";
    const date = new Date(`${dateKey}T12:00:00Z`);
    if (!Number.isFinite(date.getTime())) return dateKey;
    return new Intl.DateTimeFormat("th-TH", {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }).format(date);
  }

  formatDateTime(iso: string): string {
    try {
      const d = new Date(iso);
      return d.toLocaleString("th-TH", {
        dateStyle: "short",
        timeStyle: "short",
      });
    } catch {
      return iso;
    }
  }

  private formatForInput(iso: string): string {
    try {
      const d = new Date(iso);
      const pad = (n: number) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } catch {
      return "";
    }
  }

  private resetFormFields(): void {
    this.formTitle = "";
    this.formDescription = "";
    this.formPriority = "medium";
    this.formDueType = "none";
    this.formDueDate = "";
    this.formDueAt = "";
  }
}
