import {
  Component,
  type OnInit,
  inject,
  signal,
  computed,
} from "@angular/core";
import { RouterLink } from "@angular/router";
import {
  IonButton,
  IonContent,
  IonHeader,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from "@ionic/angular";

import {
  addDaysToDateKey,
  formatDateKey,
  formatInstant,
  getDateKeyAt,
  zonedDateTimeToIso,
} from "../calendar/calendar-time.js";
import { EventApiService } from "../core/event-api.service";
import { NoteApiService } from "../core/note-api.service";
import { ProfileApiService } from "../core/profile-api.service";
import { TaskApiService } from "../core/task-api.service";
import { SparksIconComponent } from "../ui/sparks-icon.component";

@Component({
  selector: "app-home-page",
  standalone: true,
  imports: [
    SparksIconComponent,
    IonButton,
    IonContent,
    IonHeader,
    IonSpinner,
    IonTitle,
    IonToolbar,
    RouterLink,
  ],
  template: `
    <ion-header>
      <ion-toolbar><ion-title>หน้าแรก</ion-title></ion-toolbar>
    </ion-header>
    <ion-content>
      <main class="home-page">
        <div class="aria-home-mobile">
          <div class="home-opening">
            <p class="home-date">{{ todayLabel() }}</p>
            <h1>วันนี้เป็นยังไงบ้าง?</h1>
            <p class="home-intro">ค่อย ๆ จัดการวันของคุณไปกับ Sparks</p>
            <section class="home-hero" aria-label="สรุปงานประจำวัน">
              <h2>
                {{
                  taskApi.loading() && !taskApi.tasks().length
                    ? "กำลังดูงานให้ค่ะ"
                    : taskApi.error()
                      ? "มาเริ่มวางแผนกันค่ะ"
                      : pendingTasks().length
                        ? "มี " +
                          pendingTasks().length +
                          (taskApi.nextCursor() ? "+" : "") +
                          " งานรอให้ดูแลอยู่ค่ะ"
                        : "วันนี้มีพื้นที่ให้เรื่องใหม่"
                }}
              </h2>
              <p>เริ่มจากเรื่องสำคัญที่สุด แล้วให้ Sparks ช่วยดูแลรายละเอียด</p>
              <a routerLink="/chat"
                >คุยกับ Sparks <app-sparks-icon name="actions/chevron-right"
              /></a>
              <span class="hero-monogram" aria-hidden="true">S</span>
            </section>
            <div class="home-metrics" aria-label="สรุปข้อมูลที่โหลด">
              <a routerLink="/tasks"
                ><strong>{{
                  (taskApi.loading() || taskApi.error()) &&
                  !taskApi.tasks().length
                    ? "—"
                    : pendingTasks().length + (taskApi.nextCursor() ? "+" : "")
                }}</strong
                >งานค้าง</a
              >
              <a routerLink="/calendar"
                ><strong>{{
                  (eventApi.loading() || eventApi.error()) &&
                  !eventApi.events().length
                    ? "—"
                    : todayEvents().length + (eventApi.nextCursor() ? "+" : "")
                }}</strong
                >นัดหมายวันนี้</a
              >
              <a routerLink="/tasks"
                ><strong>{{
                  (taskApi.loading() || taskApi.error()) &&
                  !taskApi.tasks().length
                    ? "—"
                    : completedTasks().length +
                      (taskApi.nextCursor() ? "+" : "")
                }}</strong
                >เสร็จแล้ว</a
              >
            </div>
            @if (taskApi.nextCursor()) {
              <p class="home-date">
                สรุปจากรายการที่โหลด เปิดหน้างานเพื่อดูเพิ่มเติม
              </p>
            }
          </div>
          <section class="home-week-section">
            <div class="section-heading">
              <h2>ตารางสัปดาห์นี้</h2>
              <a routerLink="/calendar"
                >ดูปฏิทิน <app-sparks-icon name="actions/chevron-right"
              /></a>
            </div>
            <div class="home-week">
              @for (day of weekDays(); track day.key) {
                <a
                  routerLink="/calendar"
                  [queryParams]="{ day: day.key }"
                  [class.today]="day.key === todayKey()"
                  [attr.aria-label]="day.label"
                  ><span>{{ day.weekday }}</span
                  ><b>{{ day.number }}</b></a
                >
              }
            </div>
          </section>
          <section class="home-task-section">
            <div class="section-heading">
              <h2>งานที่ควรทำต่อ</h2>
              <a routerLink="/tasks"
                >ดูทั้งหมด <app-sparks-icon name="actions/chevron-right"
              /></a>
            </div>
            @if (taskApi.loading() && !taskApi.tasks().length) {
              <p role="status">กำลังโหลดงาน…</p>
            } @else if (taskApi.error()) {
              <div class="error-retry" role="alert">
                <span>{{ taskApi.error() }}</span
                ><ion-button fill="clear" (click)="taskApi.loadTasks()"
                  >ลองอีกครั้ง</ion-button
                >
              </div>
            } @else {
              @for (task of pendingTasks().slice(0, 3); track task.id) {
                <a routerLink="/tasks" class="home-task-row"
                  ><app-sparks-icon name="navigation/tasks-inactive" /><span
                    class="home-task-copy"
                    ><strong>{{ task.title }}</strong
                    ><small>{{
                      (task.due_date && formatDueDate(task.due_date)) ||
                        (task.due_at
                          ? formatEventTime(task.due_at)
                          : "ไม่ระบุกำหนดส่ง")
                    }}</small></span
                  ><span
                    class="home-priority"
                    [class.medium]="task.priority === 'medium'"
                    [class.low]="task.priority === 'low'"
                    >{{
                      task.priority === "high"
                        ? "สำคัญมาก"
                        : task.priority === "medium"
                          ? "ปานกลาง"
                          : "ทั่วไป"
                    }}</span
                  ></a
                >
              } @empty {
                <p class="home-intro">
                  ยังไม่มีงานค้าง เพิ่มงานได้ที่หน้างานของฉัน
                </p>
              }
            }
          </section>
          <section class="home-event-section">
            <div class="section-heading">
              <h2>นัดหมายวันนี้</h2>
              <a routerLink="/calendar"
                >ดูทั้งหมด <app-sparks-icon name="actions/chevron-right"
              /></a>
            </div>
            @if (eventApi.loading() && !eventApi.events().length) {
              <p role="status">กำลังโหลดนัดหมาย…</p>
            } @else if (eventApi.error()) {
              <div class="error-retry" role="alert">
                <span>{{ eventApi.error() }}</span
                ><ion-button fill="clear" (click)="refresh()"
                  >ลองอีกครั้ง</ion-button
                >
              </div>
            } @else {
              @for (event of todayEvents().slice(0, 3); track event.id) {
                <a routerLink="/calendar" class="home-task-row"
                  ><app-sparks-icon name="calendar-tasks/clock" /><span
                    class="home-task-copy"
                    ><strong>{{ event.title }}</strong
                    ><small
                      >{{ formatEventTime(event.start_at) }}
                      {{ event.location }}</small
                    ></span
                  ></a
                >
              } @empty {
                <p class="home-intro">ยังไม่มีนัดหมายวันนี้</p>
              }
            }
          </section>
        </div>
        <div class="aria-home-desktop">
          <div class="summary-grid">
            <section
              class="summary-card calendar-summary"
              aria-labelledby="upcoming-title"
            >
              <div class="card-heading">
                <div>
                  <h2 id="upcoming-title">นัดหมายใกล้ถึง</h2>
                </div>
                <span class="summary-number">{{
                  eventApi.events().length
                }}</span>
              </div>
              @if (eventApi.loading() && eventApi.events().length === 0) {
                <div class="summary-loading">
                  <ion-spinner name="crescent" /><span>กำลังโหลด</span>
                </div>
              } @else if (eventApi.error()) {
                <p class="summary-error">{{ eventApi.error() }}</p>
              } @else if (eventApi.events().length === 0) {
                <p class="summary-empty">ยังไม่มีนัดหมายในสัปดาห์นี้</p>
              } @else {
                <ul class="upcoming-list">
                  @for (
                    event of eventApi.events().slice(0, 3);
                    track event.id
                  ) {
                    <li>
                      <time>{{ formatEventTime(event.start_at) }}</time
                      ><span>{{ event.title }}</span>
                    </li>
                  }
                </ul>
              }
              <ion-button routerLink="/calendar" fill="clear"
                >เปิดปฏิทิน <span aria-hidden="true">→</span></ion-button
              >
            </section>

            <section
              class="summary-card notes-summary"
              aria-labelledby="recent-notes-title"
            >
              <div class="card-heading">
                <div>
                  <h2 id="recent-notes-title">บันทึกล่าสุด</h2>
                </div>
                <app-sparks-icon name="memory/pin-note" />
              </div>
              @if (noteApi.loading() && noteApi.notes().length === 0) {
                <div class="summary-loading">
                  <ion-spinner name="crescent" /><span>กำลังโหลด</span>
                </div>
              } @else if (noteApi.error()) {
                <p class="summary-error">{{ noteApi.error() }}</p>
              } @else if (noteApi.notes().length === 0) {
                <p class="summary-empty">
                  ยังไม่มีบันทึก ลองเก็บไอเดียแรกไว้ที่นี่
                </p>
              } @else {
                <ul class="recent-note-list">
                  @for (note of noteApi.notes().slice(0, 3); track note.id) {
                    <li>
                      <strong>{{ note.title || "ไม่มีชื่อ" }}</strong
                      ><span>{{ note.content }}</span>
                    </li>
                  }
                </ul>
              }
              <ion-button routerLink="/notes" fill="clear"
                >เปิดบันทึก <span aria-hidden="true">→</span></ion-button
              >
            </section>
          </div>
        </div>
      </main>
    </ion-content>
  `,
  styles: `
    :host {
      --ink: #1d3035;
      --muted: #69797a;
      --line: #dce4df;
      --teal: #117878;
      --coral: #c55c42;
      display: block;
    }
    ion-content {
      --background: #f3f6f1;
    }
    .home-page {
      width: min(100% - 28px, 1040px);
      margin: 0 auto;
      padding: 28px 0 48px;
      color: var(--ink);
    }
    .welcome-panel {
      padding: clamp(22px, 5vw, 42px);
      border-radius: 10px 10px 10px 2px;
      background: var(--ink);
      color: #f7faf5;
    }
    .welcome-panel .eyebrow {
      color: #a5d1c7;
    }
    .eyebrow {
      margin: 0 0 8px;
      color: var(--teal);
      font-size: 0.72rem;
      font-weight: 700;
      letter-spacing: 0.11em;
      text-transform: uppercase;
    }
    h1,
    h2 {
      margin: 0;
      font-family: Georgia, "Noto Serif Thai", serif;
      font-weight: 600;
      letter-spacing: -0.025em;
    }
    h1 {
      font-size: clamp(2rem, 6vw, 3.2rem);
    }
    .welcome-panel > p:last-child {
      max-width: 48ch;
      margin: 10px 0 0;
      color: #d5e1dd;
      line-height: 1.7;
    }
    .summary-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
      margin-top: 18px;
    }
    .summary-card {
      min-height: 270px;
      padding: 22px;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: #fbfcf8;
    }
    .card-heading {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    h2 {
      font-size: 1.35rem;
    }
    .summary-number {
      display: grid;
      width: 48px;
      height: 48px;
      place-items: center;
      border-radius: 50%;
      background: #e7f1ed;
      color: var(--teal);
      font-size: 1.35rem;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .note-mark {
      color: var(--coral);
      background: #f8ece5;
    }
    .summary-empty,
    .summary-error {
      min-height: 74px;
      margin: 17px 0 0;
      color: var(--muted);
      line-height: 1.65;
    }
    .summary-error {
      color: #a4392b;
    }
    .summary-loading {
      display: flex;
      align-items: center;
      gap: 9px;
      min-height: 74px;
      color: var(--muted);
    }
    .upcoming-list,
    .recent-note-list {
      display: grid;
      gap: 10px;
      min-height: 74px;
      margin: 16px 0 0;
      padding: 0;
      list-style: none;
    }
    .upcoming-list li {
      display: grid;
      grid-template-columns: 65px minmax(0, 1fr);
      gap: 8px;
      font-size: 0.88rem;
    }
    .upcoming-list time {
      color: var(--teal);
      font-size: 0.78rem;
      font-variant-numeric: tabular-nums;
    }
    .upcoming-list span {
      overflow-wrap: anywhere;
    }
    .recent-note-list li {
      display: grid;
      gap: 2px;
      border-left: 2px solid #a8d2cc;
      padding-left: 10px;
    }
    .recent-note-list strong {
      font-size: 0.88rem;
    }
    .recent-note-list span {
      overflow: hidden;
      color: var(--muted);
      font-size: 0.78rem;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    ion-button {
      margin: 12px 0 0 -12px;
      --color: var(--teal);
      font-weight: 650;
    }
    @media (max-width: 680px) {
      .home-page {
        width: min(100% - 20px, 520px);
        padding-top: 16px;
      }
      .summary-grid {
        grid-template-columns: 1fr;
      }
      .summary-card {
        min-height: 230px;
        padding: 18px;
      }
    }
  `,
})
export class HomePageComponent implements OnInit {
  readonly taskApi = inject(TaskApiService);
  readonly eventApi = inject(EventApiService);
  readonly noteApi = inject(NoteApiService);
  private readonly profileApi = inject(ProfileApiService);
  readonly timeZone = signal("Asia/Bangkok");
  readonly todayKey = signal(getDateKeyAt(new Date(), "Asia/Bangkok"));
  readonly todayLabel = computed(() => formatDateKey(this.todayKey()));
  readonly pendingTasks = computed(() =>
    this.taskApi.tasks().filter((task) => task.status !== "done"),
  );
  readonly completedTasks = computed(() =>
    this.taskApi.tasks().filter((task) => task.status === "done"),
  );
  readonly todayEvents = computed(() => {
    const start = Date.parse(
      zonedDateTimeToIso(`${this.todayKey()}T00:00`, this.timeZone()),
    );
    const end = Date.parse(
      zonedDateTimeToIso(
        `${addDaysToDateKey(this.todayKey(), 1)}T00:00`,
        this.timeZone(),
      ),
    );
    return this.eventApi
      .events()
      .filter(
        (event) =>
          Date.parse(event.start_at) < end &&
          (event.end_at
            ? Date.parse(event.end_at) > start
            : Date.parse(event.start_at) >= start),
      );
  });
  readonly weekDays = computed(() => {
    const today = this.todayKey();
    const weekday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
    return Array.from({ length: 7 }, (_, index) => {
      const key = addDaysToDateKey(today, index - weekday);
      const date = new Date(`${key}T12:00:00Z`);
      return {
        key,
        number: date.getUTCDate(),
        weekday: ["จ", "อ", "พ", "พฤ", "ศ", "ส", "อา"][index],
        label: new Intl.DateTimeFormat("th-TH", {
          dateStyle: "full",
          timeZone: "UTC",
        }).format(date),
      };
    });
  });
  private entered = false;
  ionViewWillEnter(): void {
    if (this.entered) void this.refresh();
    this.entered = true;
  }

  formatDueDate(dateKey: string): string {
    if (dateKey === this.todayKey()) return "กำหนดวันนี้";
    const date = new Date(`${dateKey}T12:00:00Z`);
    if (!Number.isFinite(date.getTime())) return dateKey;
    return `กำหนด ${new Intl.DateTimeFormat("th-TH", {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }).format(date)}`;
  }

  async ngOnInit(): Promise<void> {
    await this.refresh();
  }

  async refresh(): Promise<void> {
    const tasks = this.taskApi.loadTasks().catch(() => undefined);
    const notes = this.noteApi.loadNotes("", 3).catch(() => undefined);
    try {
      const profile = await this.profileApi.load();
      this.timeZone.set(profile.timezone);
    } catch {
      // The profile's configured default is Asia/Bangkok.
    }
    const today = getDateKeyAt(new Date(), this.timeZone());
    this.todayKey.set(today);
    const startAt = zonedDateTimeToIso(`${today}T00:00`, this.timeZone());
    const endAt = zonedDateTimeToIso(
      `${addDaysToDateKey(today, 7)}T00:00`,
      this.timeZone(),
    );
    await Promise.allSettled([
      tasks,
      this.eventApi.loadEvents(startAt, endAt),
      notes,
    ]);
  }

  formatEventTime(instant: string): string {
    return formatInstant(instant, this.timeZone(), {
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
}
