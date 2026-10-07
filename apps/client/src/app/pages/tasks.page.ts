import {
  Component,
  type OnInit,
  inject,
  signal,
  computed,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import {
  IonBadge,
  IonButton,
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonCardTitle,
  IonCheckbox,
  IonContent,
  IonHeader,
  IonInput,
  IonItem,
  IonLabel,
  IonList,
  IonSegment,
  IonSegmentButton,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTextarea,
  IonTitle,
  IonToolbar,
} from "@ionic/angular";
import type { Task, TaskPriority, TaskStatus } from "@secretary/contracts";

import { TaskApiService } from "../core/task-api.service";

@Component({
  selector: "app-tasks-page",
  standalone: true,
  imports: [
    FormsModule,
    IonBadge,
    IonButton,
    IonCard,
    IonCardContent,
    IonCardHeader,
    IonCardTitle,
    IonCheckbox,
    IonContent,
    IonHeader,
    IonInput,
    IonItem,
    IonLabel,
    IonList,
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
          <ion-button
            expand="block"
            (click)="showCreateForm.set(!showCreateForm())"
          >
            {{ showCreateForm() ? "✕ ปิดแบบฟอร์ม" : "+ เพิ่มงานใหม่" }}
          </ion-button>
        </div>

        <!-- Create / Edit Form -->
        @if (showCreateForm() || editingTaskId()) {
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
        }

        <!-- Loading spinner -->
        @if (taskApi.loading() && tasks().length === 0) {
          <div class="spinner-center">
            <ion-spinner name="crescent" />
            <p>กำลังโหลดรายการงาน...</p>
          </div>
        }

        <!-- Empty state -->
        @if (!taskApi.loading() && filteredTasks().length === 0) {
          <div class="empty-state">
            <p class="empty-icon">📝</p>
            <h3>ไม่มีงานในหมวดหมู่นี้</h3>
            <p>คุณสามารถกดปุ่ม "+ เพิ่มงานใหม่" เพื่อสร้างงาน</p>
          </div>
        }

        <!-- Task List -->
        @if (filteredTasks().length > 0) {
          <ion-list class="task-list">
            @for (task of filteredTasks(); track task.id) {
              <ion-card
                class="task-card"
                [class.done-card]="task.status === 'done'"
              >
                <ion-card-content>
                  <div class="task-header-row">
                    <div class="checkbox-title">
                      <ion-checkbox
                        [checked]="task.status === 'done'"
                        (ionChange)="toggleTaskComplete(task)"
                      />
                      <span
                        class="task-title"
                        [class.completed]="task.status === 'done'"
                      >
                        {{ task.title }}
                      </span>
                    </div>

                    <div class="badges">
                      <ion-badge [color]="getPriorityColor(task.priority)">
                        {{ getPriorityLabel(task.priority) }}
                      </ion-badge>
                      <ion-badge [color]="getStatusColor(task.status)">
                        {{ getStatusLabel(task.status) }}
                      </ion-badge>
                    </div>
                  </div>

                  @if (task.description) {
                    <p class="task-desc">{{ task.description }}</p>
                  }

                  <div class="task-footer">
                    <div class="due-info">
                      @if (task.due_date) {
                        <span class="due-tag"
                          >📅 กำหนดส่ง: {{ task.due_date }}</span
                        >
                      }
                      @if (task.due_at) {
                        <span class="due-tag"
                          >⏰ กำหนดส่ง: {{ formatDateTime(task.due_at) }}</span
                        >
                      }
                    </div>

                    <div class="item-actions">
                      <ion-button
                        fill="clear"
                        size="small"
                        color="primary"
                        (click)="startEdit(task)"
                      >
                        แก้ไข
                      </ion-button>
                      <ion-button
                        fill="clear"
                        size="small"
                        color="danger"
                        (click)="deleteTask(task.id)"
                      >
                        ลบ
                      </ion-button>
                    </div>
                  </div>
                </ion-card-content>
              </ion-card>
            }
          </ion-list>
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
    .tasks-container {
      max-width: 720px;
      margin: 0 auto;
    }
    .action-bar {
      margin-bottom: 1rem;
    }
    .task-form-card {
      margin-bottom: 1.5rem;
      border: 1px solid var(--ion-color-light-shade);
    }
    .form-actions {
      display: flex;
      gap: 0.5rem;
      margin-top: 1rem;
    }
    .spinner-center {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 3rem 1rem;
      color: var(--ion-color-medium);
    }
    .empty-state {
      text-align: center;
      padding: 3rem 1rem;
      color: var(--ion-color-medium);
    }
    .empty-icon {
      font-size: 3rem;
      margin: 0 0 0.5rem;
    }
    .task-list {
      background: transparent;
      padding: 0;
    }
    .task-card {
      margin: 0.5rem 0;
      transition: opacity 0.2s;
    }
    .done-card {
      opacity: 0.75;
    }
    .task-header-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .checkbox-title {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      flex: 1;
    }
    .task-title {
      font-size: 1.05rem;
      font-weight: 600;
      color: var(--ion-color-dark);
    }
    .task-title.completed {
      text-decoration: line-through;
      color: var(--ion-color-medium);
    }
    .badges {
      display: flex;
      gap: 0.25rem;
    }
    .task-desc {
      margin: 0.5rem 0 0.5rem 2.25rem;
      font-size: 0.9rem;
      color: var(--ion-color-step-600);
      white-space: pre-line;
    }
    .task-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-top: 0.5rem;
      padding-top: 0.5rem;
      border-top: 1px solid var(--ion-color-light);
    }
    .due-info {
      font-size: 0.8rem;
      color: var(--ion-color-medium);
    }
    .due-tag {
      display: inline-block;
    }
    .item-actions {
      display: flex;
      gap: 0.25rem;
    }
    .error-text {
      color: var(--ion-color-danger);
      font-size: 0.85rem;
      margin-top: 0.5rem;
    }
  `,
})
export class TasksPageComponent implements OnInit {
  readonly taskApi = inject(TaskApiService);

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
    if (filter === "all") return list;
    return list.filter((t) => t.status === filter);
  });

  async ngOnInit(): Promise<void> {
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
    }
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

  getPriorityColor(priority: TaskPriority): string {
    switch (priority) {
      case "high":
        return "danger";
      case "medium":
        return "warning";
      case "low":
        return "success";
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

  getStatusColor(status: TaskStatus): string {
    switch (status) {
      case "done":
        return "success";
      case "doing":
        return "primary";
      case "todo":
        return "medium";
    }
  }

  getStatusLabel(status: TaskStatus): string {
    switch (status) {
      case "done":
        return "เสร็จสิ้น";
      case "doing":
        return "กำลังทำ";
      case "todo":
        return "ต้องทำ";
    }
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
