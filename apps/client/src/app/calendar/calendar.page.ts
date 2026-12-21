import {
  Component,
  type OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
  DestroyRef,
} from "@angular/core";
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
import type { Event, EventCategory } from "@secretary/contracts";
import { CALENDAR_CATEGORIES, deviceAllDayCategory } from "./calendar-category";

import { EventApiService } from "../core/event-api.service";
import { DeviceCalendarService } from "../core/device-calendar.service";
import { DeviceAllDayService } from "../core/device-all-day.service";
import { allDayOnDate } from "../core/device-all-day";
import { DeviceCalendarPanelComponent } from "./device-calendar-panel.component";
import { PhoneCalendarPanelComponent } from "./phone-calendar-panel.component";
import { ProfileApiService } from "../core/profile-api.service";
import { ActivatedRoute } from "@angular/router";
import { SparksIconComponent } from "../ui/sparks-icon.component";
import { EditorSheetComponent } from "../ui/editor-sheet.component";
import {
  buildCalendarGrid,
  formatDateKey,
  formatInstant,
  getDateKeyAt,
  getMonthAt,
  instantToZonedInput,
  monthRange,
  zonedDateTimeToIso,
  zonedDayBounds,
  type CalendarMonth,
} from "./calendar-time.js";

@Component({
  selector: "app-calendar-page",
  standalone: true,
  imports: [
    DeviceCalendarPanelComponent,
    PhoneCalendarPanelComponent,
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
        <ion-title>ปฏิทิน</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <main class="calendar-page">
        <section class="calendar-heading" aria-labelledby="calendar-title">
          <div>
            <p class="eyebrow">เวลาทั้งหมด · {{ timeZone() }}</p>
            <h1 id="calendar-title">นัดหมายของคุณ</h1>
            <p class="intro">มองเดือนนี้ แล้วเลือกวันเพื่อดูแผนในแต่ละวัน</p>
          </div>
          <ion-button class="new-event" (click)="openCreateForm()">
            <app-sparks-icon name="actions/add" />เพิ่มนัดหมาย
          </ion-button>
        </section>

        <app-device-calendar-panel />
        <app-phone-calendar-panel />
        <section class="calendar-shell" aria-label="ปฏิทินรายเดือนและกำหนดการ">
          <div class="month-toolbar">
            <div class="month-title">
              <span>{{ monthLabel() }}</span>
              <small>{{ monthCountLabel() }}</small>
            </div>
            <div class="month-actions" aria-label="เปลี่ยนเดือน">
              <ion-button
                fill="clear"
                aria-label="เดือนก่อนหน้า"
                (click)="changeMonth(-1)"
                ><app-sparks-icon name="actions/back"
              /></ion-button>
              <ion-button fill="outline" (click)="goToToday()"
                >วันนี้</ion-button
              >
              <ion-button
                fill="clear"
                aria-label="เดือนถัดไป"
                (click)="changeMonth(1)"
                ><app-sparks-icon name="actions/chevron-right"
              /></ion-button>
            </div>
          </div>

          <div
            class="category-filters"
            role="group"
            aria-label="กรองประเภทปฏิทิน"
          >
            <button
              type="button"
              [attr.aria-pressed]="categoryFilter() === 'all'"
              (click)="categoryFilter.set('all')"
            >
              ทั้งหมด
            </button>
            @for (category of categories; track category.value) {
              <button
                type="button"
                [attr.aria-pressed]="categoryFilter() === category.value"
                (click)="categoryFilter.set(category.value)"
              >
                <span
                  class="category-swatch"
                  [style.background]="category.color"
                  aria-hidden="true"
                ></span
                >{{ category.label }}
              </button>
            }
          </div>

          <div class="calendar-layout">
            <div class="month-view">
              <div class="weekday-row" aria-hidden="true">
                @for (weekday of weekdays; track weekday) {
                  <span>{{ weekday }}</span>
                }
              </div>
              <div class="day-grid" role="grid" aria-label="เลือกวันที่">
                @for (day of days(); track day.key) {
                  <button
                    class="day-cell"
                    type="button"
                    role="gridcell"
                    [class.outside-month]="!day.inMonth"
                    [class.selected-day]="selectedDay() === day.key"
                    [class.today]="todayKey() === day.key"
                    [attr.aria-pressed]="selectedDay() === day.key"
                    [attr.aria-label]="dayLabel(day.key)"
                    (click)="selectDay(day.key)"
                  >
                    <span class="day-number">{{ day.day }}</span>
                    @if (eventCount(day.key) > 0) {
                      <span class="event-mark" aria-hidden="true">
                        @for (dot of eventDots(day.key); track dot) {
                          <i [style.background]="categoryColor(dot)"></i>
                        }
                      </span>
                    }
                  </button>
                }
              </div>
              <p class="timezone-note">เวลาแสดงตามเขตเวลาที่ตั้งไว้ในโปรไฟล์</p>
            </div>

            <aside class="agenda" aria-live="polite">
              <div class="agenda-heading">
                <div>
                  <p class="eyebrow">กำหนดการ</p>
                  <h2>{{ selectedDayLabel() }}</h2>
                </div>
                <button
                  class="text-action"
                  type="button"
                  (click)="openCreateForm()"
                >
                  + เพิ่ม
                </button>
              </div>

              @if (selectedAllDay().length) {
                <ol
                  class="agenda-list"
                  aria-label="รายการทั้งวันจากปฏิทินมือถือ"
                >
                  @for (item of selectedAllDay(); track item.id) {
                    <li class="agenda-item">
                      <span class="time-rail">ทั้งวัน</span>
                      <div class="event-copy">
                        <strong>{{ item.title }}</strong>
                        <span
                          class="category-label"
                          [style.color]="
                            categoryColor(allDayCategory(item.calendar))
                          "
                          >{{
                            categoryLabel(allDayCategory(item.calendar))
                          }}</span
                        >
                        <span class="event-end"
                          >{{ item.calendar }} · อ่านจากมือถือ</span
                        >
                        @if (item.description) {
                          <p>{{ item.description }}</p>
                        }
                      </div>
                    </li>
                  }
                </ol>
              }
              @if (deviceAllDay.error()) {
                <p class="error-message" role="status">
                  {{ deviceAllDay.error() }}
                </p>
              }
              @if (
                eventApi.loading() &&
                events().length === 0 &&
                selectedAllDay().length === 0
              ) {
                <div class="agenda-state">
                  <ion-spinner name="crescent" /><span>กำลังโหลดนัดหมาย</span>
                </div>
              } @else if (eventApi.error()) {
                <div class="error-retry" role="alert">
                  <p>{{ eventApi.error() }}</p>
                  <ion-button fill="clear" (click)="loadMonth(true)"
                    >ลองอีกครั้ง</ion-button
                  >
                </div>
              } @else if (
                selectedEvents().length === 0 &&
                selectedAllDay().length === 0 &&
                !deviceAllDay.error() &&
                !deviceAllDay.shared.busy() &&
                !deviceAllDay.shared.error() &&
                !deviceAllDay.shared.view()?.pending
              ) {
                <div class="empty-agenda">
                  <img
                    class="status-art"
                    src="assets/ui/illustrations/calendar.jpg"
                    alt=""
                    width="100"
                    height="86"
                  />
                  <p>
                    {{
                      categoryFilter() === "all"
                        ? "วันนี้ยังไม่มีรายการ"
                        : "วันนี้ไม่มีรายการในหมวดที่เลือก"
                    }}
                  </p>
                  <button
                    class="text-action"
                    type="button"
                    (click)="openCreateForm()"
                  >
                    วางแผนวันนี้
                  </button>
                </div>
              } @else if (selectedEvents().length > 0) {
                <ol class="agenda-list">
                  @for (event of selectedEvents(); track event.id) {
                    <li class="agenda-item">
                      <span class="time-rail">{{
                        formatTime(event.start_at)
                      }}</span>
                      <div class="event-copy">
                        <strong>{{ event.title }}</strong>
                        <span
                          class="category-label"
                          [style.color]="
                            categoryColor(event.category ?? 'appointment')
                          "
                          >{{
                            categoryLabel(event.category ?? "appointment")
                          }}</span
                        >
                        @if (event.end_at) {
                          <span class="event-end"
                            >ถึง {{ formatTime(event.end_at) }}</span
                          >
                        }
                        @if (event.location) {
                          <span class="event-location">{{
                            event.location
                          }}</span>
                        }
                        @if (event.description) {
                          <p>{{ event.description }}</p>
                        }
                        <div class="event-actions">
                          <button
                            class="text-action"
                            type="button"
                            (click)="startEdit(event)"
                          >
                            <app-sparks-icon name="actions/edit" />แก้ไข
                          </button>
                          <button
                            class="text-action danger-action"
                            type="button"
                            (click)="deleteEvent(event)"
                          >
                            <app-sparks-icon name="actions/delete" />ลบ
                          </button>
                        </div>
                      </div>
                    </li>
                  }
                </ol>
              }
              @if (eventApi.nextCursor()) {
                <button
                  class="load-more"
                  type="button"
                  [disabled]="eventApi.loading()"
                  (click)="loadMore()"
                >
                  โหลดนัดหมายเพิ่มเติม
                </button>
              }
            </aside>
          </div>
        </section>

        @if (eventApi.error() || errorMessage()) {
          <p class="error-message" role="alert">
            {{ errorMessage() ?? eventApi.error() }}
          </p>
        }

        <app-editor-sheet
          [open]="showForm()"
          [busy]="eventApi.loading()"
          label="เพิ่มหรือแก้ไขนัดหมาย"
          (closed)="cancelForm()"
        >
          <section class="event-form-shell" aria-labelledby="event-form-title">
            <div class="form-heading">
              <div>
                <p class="eyebrow">
                  {{ editingEventId() ? "แก้ไขรายละเอียด" : "เพิ่มลงในปฏิทิน" }}
                </p>
                <h2 id="event-form-title">
                  {{ editingEventId() ? "แก้ไขนัดหมาย" : "นัดหมายใหม่" }}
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
            <form (ngSubmit)="saveEvent()">
              <label class="field-label" for="event-category">ประเภท</label>
              <select
                id="event-category"
                name="eventCategory"
                [(ngModel)]="formCategory"
              >
                @for (category of categories; track category.value) {
                  <option [value]="category.value">{{ category.label }}</option>
                }
              </select>
              <label class="field-label" for="event-title">ชื่อนัดหมาย</label>
              <ion-input
                id="event-title"
                name="eventTitle"
                [(ngModel)]="formTitle"
                maxlength="200"
                required
                placeholder="เช่น ประชุมทีม"
              />
              <div class="time-fields">
                <div>
                  <label class="field-label" for="event-start">เริ่ม</label>
                  <ion-input
                    id="event-start"
                    name="eventStart"
                    type="datetime-local"
                    [(ngModel)]="formStartAt"
                    required
                  />
                </div>
                <div>
                  <label class="field-label" for="event-end"
                    >สิ้นสุด (ไม่บังคับ)</label
                  >
                  <ion-input
                    id="event-end"
                    name="eventEnd"
                    type="datetime-local"
                    [(ngModel)]="formEndAt"
                  />
                </div>
              </div>
              <label class="field-label" for="event-location">สถานที่</label>
              <ion-input
                id="event-location"
                name="eventLocation"
                [(ngModel)]="formLocation"
                maxlength="500"
                placeholder="เพิ่มสถานที่หรือช่องทางประชุม"
              />
              <label class="field-label" for="event-description"
                >รายละเอียด</label
              >
              <ion-textarea
                id="event-description"
                name="eventDescription"
                [(ngModel)]="formDescription"
                rows="3"
                maxlength="5000"
                placeholder="รายละเอียดเพิ่มเติม"
              />
              @if (formError()) {
                <p class="error-message" role="alert">{{ formError() }}</p>
              }
              <div class="form-actions">
                <ion-button
                  type="submit"
                  [disabled]="
                    eventApi.loading() || !formTitle.trim() || !formStartAt
                  "
                >
                  {{ editingEventId() ? "บันทึกการแก้ไข" : "บันทึกนัดหมาย" }}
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
      --paper: #fbfcf8;
      --teal: #117878;
      --coral: #c55c42;
      display: block;
    }
    ion-content {
      --background: #f3f6f1;
    }
    .calendar-page {
      width: min(100% - 28px, 1120px);
      margin: 0 auto;
      padding: 24px 0 48px;
      color: var(--ink);
    }
    .calendar-heading {
      display: flex;
      align-items: end;
      justify-content: space-between;
      gap: 18px;
      margin: 4px 2px 20px;
    }
    .calendar-heading h1,
    .agenda h2,
    .form-heading h2 {
      margin: 0;
      color: var(--ink);
      font-family: Georgia, "Noto Serif Thai", serif;
      font-weight: 600;
      letter-spacing: -0.025em;
    }
    .calendar-heading h1 {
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
    .new-event {
      --background: var(--ink);
      --background-activated: #314a4e;
      --border-radius: 5px;
      --box-shadow: none;
      font-weight: 650;
    }
    .calendar-shell,
    .event-form-shell {
      overflow: hidden;
      border: 1px solid var(--line);
      border-radius: 12px;
      background: var(--paper);
      box-shadow: 0 12px 32px #1d30350b;
    }
    .month-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 16px 20px;
      border-bottom: 1px solid var(--line);
    }
    .month-title {
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 12px;
      font-family: Georgia, "Noto Serif Thai", serif;
      font-size: 1.35rem;
      font-weight: 600;
    }
    .month-title small {
      color: var(--muted);
      font-family: Inter, "Noto Sans Thai", sans-serif;
      font-size: 0.76rem;
      font-weight: 400;
    }
    .month-actions {
      display: flex;
      align-items: center;
    }
    .month-actions ion-button {
      margin: 0;
    }
    .calendar-layout {
      display: grid;
      grid-template-columns: minmax(0, 1.55fr) minmax(260px, 0.8fr);
    }
    .month-view {
      padding: 18px 20px 14px;
    }
    .weekday-row,
    .day-grid {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
    }
    .weekday-row {
      margin-bottom: 7px;
      color: var(--muted);
      font-size: 0.74rem;
      text-align: center;
    }
    .day-cell {
      display: flex;
      min-width: 0;
      min-height: 62px;
      flex-direction: column;
      align-items: center;
      justify-content: flex-start;
      gap: 5px;
      margin: 1px;
      padding: 8px 2px 4px;
      border: 1px solid transparent;
      border-radius: 8px;
      background: transparent;
      color: var(--ink);
      cursor: pointer;
      font: inherit;
      transition:
        background-color 0.15s ease,
        border-color 0.15s ease;
    }
    .day-cell:hover {
      background: #eaf2ef;
    }
    .day-cell:focus-visible,
    .text-action:focus-visible,
    .close-form:focus-visible,
    .load-more:focus-visible {
      outline: 3px solid #65b7b1;
      outline-offset: 2px;
    }
    .day-number {
      display: grid;
      width: 30px;
      height: 30px;
      place-items: center;
      border-radius: 50%;
    }
    .outside-month {
      color: #a7b1ae;
    }
    .today .day-number {
      border: 1px solid var(--teal);
      color: var(--teal);
    }
    .selected-day {
      border-color: #c7dfdb;
      background: #edf6f3;
    }
    .selected-day .day-number {
      background: var(--ink);
      color: white;
    }
    .event-mark {
      display: flex;
      height: 5px;
      gap: 3px;
    }
    .event-mark i {
      width: 4px;
      height: 4px;
      border-radius: 50%;
      background: var(--coral);
    }
    .timezone-note {
      margin: 13px 0 0;
      color: var(--muted);
      font-size: 0.74rem;
    }
    .agenda {
      min-height: 360px;
      padding: 21px 20px;
      border-left: 1px solid var(--line);
      background: #f8faf6;
    }
    .agenda-heading,
    .form-heading {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .agenda h2 {
      font-size: 1.16rem;
      line-height: 1.4;
    }
    .text-action {
      border: 0;
      background: transparent;
      color: var(--teal);
      cursor: pointer;
      font: inherit;
      font-size: 0.82rem;
      font-weight: 650;
    }
    .danger-action {
      color: var(--coral);
    }
    .empty-agenda {
      display: grid;
      justify-items: start;
      gap: 7px;
      padding: 38px 0;
      color: var(--muted);
    }
    .empty-agenda p {
      margin: 0;
    }
    .empty-glyph {
      color: #9bbab3;
      font-size: 1.8rem;
      line-height: 1;
    }
    .agenda-state {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 34px 0;
      color: var(--muted);
    }
    .agenda-list {
      display: grid;
      gap: 17px;
      margin: 20px 0 0;
      padding: 0;
      list-style: none;
    }
    .agenda-item {
      display: grid;
      grid-template-columns: 54px minmax(0, 1fr);
      gap: 12px;
    }
    .time-rail {
      padding-top: 2px;
      color: var(--teal);
      font-variant-numeric: tabular-nums;
      font-size: 0.78rem;
      font-weight: 700;
    }
    .event-copy {
      min-width: 0;
      padding-left: 12px;
      border-left: 2px solid #a8d2cc;
    }
    .event-copy strong,
    .event-end,
    .event-location {
      display: block;
      overflow-wrap: anywhere;
    }
    .event-copy strong {
      font-size: 0.95rem;
    }
    .event-end,
    .event-location {
      margin-top: 3px;
      color: var(--muted);
      font-size: 0.78rem;
    }
    .event-copy p {
      margin: 7px 0 0;
      color: #516265;
      font-size: 0.84rem;
      line-height: 1.55;
      white-space: pre-line;
    }
    .event-actions {
      display: flex;
      gap: 11px;
      margin-top: 5px;
    }
    .load-more {
      width: 100%;
      margin-top: 18px;
      padding: 10px;
      border: 1px solid var(--line);
      border-radius: 5px;
      background: transparent;
      color: var(--teal);
      cursor: pointer;
    }
    .event-form-shell {
      margin-top: 18px;
      padding: 20px;
    }
    .form-heading {
      margin-bottom: 16px;
    }
    .form-heading h2 {
      font-size: 1.3rem;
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
      display: block;
      margin: 14px 0 6px;
      color: #405254;
      font-size: 0.82rem;
      font-weight: 650;
    }
    ion-input,
    ion-textarea {
      --background: white;
      --padding-start: 12px;
      --padding-end: 12px;
      border: 1px solid var(--line);
      border-radius: 5px;
    }
    .category-filters {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      padding: 12px 16px;
      border-bottom: 1px solid var(--line);
    }
    .category-filters button {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 8px 12px;
      min-height: 44px;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: var(--aria-surface, white);
      color: var(--aria-ink, #1f1b23);
      font: inherit;
      font-size: 14px;
      cursor: pointer;
    }
    .category-filters button[aria-pressed="true"] {
      border-color: var(--aria-primary, #b5263a);
      background: #faedf0;
      font-weight: 700;
    }
    .category-filters button:hover {
      background: #faedf0;
    }
    .category-filters button:focus-visible,
    select:focus-visible {
      outline: 2px solid var(--aria-primary, #b5263a);
      outline-offset: 3px;
    }
    .category-swatch {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      flex: none;
    }
    .category-label {
      display: block;
      font-size: 14px;
      font-weight: 650;
    }
    select {
      width: 100%;
      min-height: 44px;
      padding: 10px 12px;
      border: 1px solid var(--line);
      border-radius: 5px;
      background: white;
      color: var(--aria-ink, #1f1b23);
      font: inherit;
      font-size: 16px;
    }
    .time-fields {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    .form-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      margin-top: 18px;
    }
    .error-message {
      margin: 12px 2px;
      color: #a4392b;
      font-size: 0.88rem;
    }
    @media (max-width: 740px) {
      .calendar-page {
        width: min(100% - 20px, 560px);
        padding-top: 16px;
      }
      .calendar-heading {
        align-items: center;
      }
      .calendar-heading .intro {
        max-width: 36ch;
        font-size: 0.86rem;
      }
      .new-event {
        flex: 0 0 auto;
      }
      .calendar-layout {
        grid-template-columns: 1fr;
      }
      .month-view {
        padding: 12px 10px;
      }
      .day-cell {
        min-height: 50px;
        padding-top: 5px;
      }
      .agenda {
        min-height: 0;
        border-top: 1px solid var(--line);
        border-left: 0;
        padding: 18px 16px;
      }
      .time-fields {
        grid-template-columns: 1fr;
        gap: 0;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .day-cell {
        transition: none;
      }
    }
  `,
})
export class CalendarPageComponent implements OnInit {
  private readonly deviceCalendar = inject(DeviceCalendarService);
  readonly deviceAllDay = inject(DeviceAllDayService);
  private readonly route = inject(ActivatedRoute);
  readonly eventApi = inject(EventApiService);
  private readonly profileApi = inject(ProfileApiService);
  readonly events = this.eventApi.events;
  readonly categories = CALENDAR_CATEGORIES;
  readonly allDayCategory = deviceAllDayCategory;
  readonly categoryFilter = signal<EventCategory | "all">("all");
  readonly filteredEvents = computed(() =>
    this.events().filter((event) =>
      this.matchesCategory(event.category ?? "appointment"),
    ),
  );
  readonly filteredAllDay = computed(() =>
    this.deviceAllDay
      .items()
      .filter((item) =>
        this.matchesCategory(deviceAllDayCategory(item.calendar)),
      ),
  );
  readonly timeZone = signal("Asia/Bangkok");
  readonly month = signal<CalendarMonth>(
    getMonthAt(new Date(), "Asia/Bangkok"),
  );
  readonly selectedDay = signal(getDateKeyAt(new Date(), "Asia/Bangkok"));
  readonly showForm = signal(false);
  readonly editingEventId = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);
  readonly formError = signal<string | null>(null);
  readonly weekdays = ["จ", "อ", "พ", "พฤ", "ศ", "ส", "อา"];
  readonly days = computed(() =>
    buildCalendarGrid(this.month().year, this.month().month),
  );
  readonly monthLabel = computed(() =>
    new Intl.DateTimeFormat("th-TH", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(
      new Date(Date.UTC(this.month().year, this.month().month - 1, 1, 12)),
    ),
  );
  readonly monthCountLabel = computed(() => {
    const count = this.filteredEvents().length + this.filteredAllDay().length;
    return `${count} รายการในช่วงที่แสดง`;
  });
  readonly todayKey = computed(() => getDateKeyAt(new Date(), this.timeZone()));
  readonly selectedDayLabel = computed(() => formatDateKey(this.selectedDay()));
  readonly selectedEvents = computed(() =>
    this.filteredEvents()
      .filter((event) => this.eventIsOnDay(event, this.selectedDay()))
      .sort(
        (left, right) => Date.parse(left.start_at) - Date.parse(right.start_at),
      ),
  );
  readonly selectedAllDay = computed(() =>
    this.filteredAllDay().filter((item) =>
      allDayOnDate(item, this.selectedDay()),
    ),
  );

  formTitle = "";
  formCategory: EventCategory = "appointment";
  formDescription = "";
  formLocation = "";
  formStartAt = "";
  formEndAt = "";
  private formVersion: number | undefined;
  private active = true;

  constructor() {
    const refresh = () => {
      if (
        this.active &&
        !this.deviceAllDay.available &&
        document.visibilityState === "visible" &&
        !this.eventApi.loading()
      )
        void this.loadMonth(true);
    };
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    inject(DestroyRef).onDestroy(() => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      this.deviceAllDay.shared.setActive(false);
    });
    effect(() => {
      if (this.deviceCalendar.revision() > 0)
        untracked(() => {
          void this.loadMonth(true);
        });
    });
  }

  async ngOnInit(): Promise<void> {
    try {
      const profile = await this.profileApi.load();
      this.timeZone.set(profile.timezone);
      this.month.set(getMonthAt(new Date(), profile.timezone));
      this.selectedDay.set(getDateKeyAt(new Date(), profile.timezone));
    } catch {
      // The workspace default keeps the calendar usable while profile data reloads.
    }
    this.applyRequestedDay();
    await this.loadMonth();
  }

  private entered = false;
  ionViewWillEnter(): void {
    this.active = true;
    this.deviceAllDay.shared.setActive(true);
    if (this.entered) {
      this.applyRequestedDay();
      void this.loadMonth();
    }
    this.entered = true;
  }

  ionViewWillLeave(): void {
    this.active = false;
    this.deviceAllDay.shared.setActive(false);
  }

  private applyRequestedDay(): boolean {
    const day = this.route.snapshot.queryParamMap.get("day");
    if (
      !day ||
      !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      !Number.isFinite(Date.parse(`${day}T12:00:00Z`)) ||
      new Date(`${day}T12:00:00Z`).toISOString().slice(0, 10) !== day ||
      this.selectedDay() === day
    )
      return false;
    this.selectedDay.set(day);
    const [year, month] = day.split("-").map(Number);
    this.month.set({ year, month });
    return true;
  }

  async loadMonth(force = false): Promise<void> {
    const range = monthRange(
      this.month().year,
      this.month().month,
      this.timeZone(),
    );
    await Promise.allSettled([
      this.deviceAllDay.load(
        range.start_at,
        range.end_at,
        `${this.month().year}-${String(this.month().month).padStart(2, "0")}`,
      ),
      this.eventApi.loadEvents(range.start_at, range.end_at, force),
    ]);
  }

  async changeMonth(offset: number): Promise<void> {
    const next = new Date(
      Date.UTC(this.month().year, this.month().month - 1 + offset, 1),
    );
    this.month.set({
      year: next.getUTCFullYear(),
      month: next.getUTCMonth() + 1,
    });
    this.selectedDay.set(
      `${this.month().year}-${String(this.month().month).padStart(2, "0")}-01`,
    );
    await this.loadMonth();
  }

  async goToToday(): Promise<void> {
    const today = new Date();
    this.month.set(getMonthAt(today, this.timeZone()));
    this.selectedDay.set(getDateKeyAt(today, this.timeZone()));
    await this.loadMonth();
  }

  selectDay(day: string): void {
    this.selectedDay.set(day);
    const [year, month] = day.split("-").map(Number);
    if (
      year &&
      month &&
      (year !== this.month().year || month !== this.month().month)
    ) {
      this.month.set({ year, month });
      void this.loadMonth();
    }
  }

  eventCount(day: string): number {
    return (
      this.filteredEvents().filter((event) => this.eventIsOnDay(event, day))
        .length +
      this.filteredAllDay().filter((item) => allDayOnDate(item, day)).length
    );
  }

  eventDots(day: string): EventCategory[] {
    return [
      ...new Set([
        ...this.filteredEvents()
          .filter((event) => this.eventIsOnDay(event, day))
          .map((event) => event.category ?? "appointment"),
        ...this.filteredAllDay()
          .filter((item) => allDayOnDate(item, day))
          .map((item) => deviceAllDayCategory(item.calendar)),
      ]),
    ];
  }

  matchesCategory(category: EventCategory): boolean {
    return (
      this.categoryFilter() === "all" || this.categoryFilter() === category
    );
  }

  categoryLabel(category: EventCategory): string {
    return this.categories.find((item) => item.value === category)!.label;
  }

  categoryColor(category: EventCategory): string {
    return this.categories.find((item) => item.value === category)!.color;
  }

  dayLabel(day: string): string {
    return `${formatDateKey(day)} · ${this.eventCount(day)} รายการ${this.categoryFilter() === "all" ? "" : " · " + this.categoryLabel(this.categoryFilter() as EventCategory)}`;
  }

  openCreateForm(): void {
    this.formVersion = undefined;
    this.editingEventId.set(null);
    this.formTitle = "";
    this.formCategory =
      this.categoryFilter() === "all"
        ? "appointment"
        : (this.categoryFilter() as EventCategory);
    this.formDescription = "";
    this.formLocation = "";
    this.formStartAt = `${this.selectedDay()}T09:00`;
    this.formEndAt = `${this.selectedDay()}T10:00`;
    this.formError.set(null);
    this.showForm.set(true);
  }

  startEdit(event: Event): void {
    this.formVersion = event.version;
    this.editingEventId.set(event.id);
    this.formTitle = event.title;
    this.formCategory = event.category ?? "appointment";
    this.formDescription = event.description ?? "";
    this.formLocation = event.location ?? "";
    this.formStartAt = instantToZonedInput(event.start_at, this.timeZone());
    this.formEndAt = event.end_at
      ? instantToZonedInput(event.end_at, this.timeZone())
      : "";
    this.formError.set(null);
    this.showForm.set(true);
  }

  cancelForm(): void {
    this.formVersion = undefined;
    this.showForm.set(false);
    this.editingEventId.set(null);
    this.formError.set(null);
  }

  async saveEvent(): Promise<void> {
    this.formError.set(null);
    try {
      const startAt = zonedDateTimeToIso(this.formStartAt, this.timeZone());
      const endAt = this.formEndAt
        ? zonedDateTimeToIso(this.formEndAt, this.timeZone())
        : null;
      if (endAt && Date.parse(endAt) <= Date.parse(startAt)) {
        this.formError.set("เวลาสิ้นสุดต้องอยู่หลังเวลาเริ่ม");
        return;
      }
      const eventId = this.editingEventId();
      if (eventId) {
        await this.eventApi.update(eventId, {
          title: this.formTitle.trim(),
          category: this.formCategory,
          description: this.formDescription.trim() || null,
          location: this.formLocation.trim() || null,
          start_at: startAt,
          end_at: endAt,
          expected_version: this.formVersion,
        });
      } else {
        await this.eventApi.create({
          title: this.formTitle.trim(),
          category: this.formCategory,
          description: this.formDescription.trim() || null,
          location: this.formLocation.trim() || null,
          start_at: startAt,
          end_at: endAt,
        });
      }
      this.selectedDay.set(getDateKeyAt(new Date(startAt), this.timeZone()));
      this.month.set(getMonthAt(new Date(startAt), this.timeZone()));
      this.cancelForm();
      await this.loadMonth();
    } catch (error) {
      this.formError.set(
        error instanceof Error &&
          /Event was changed|VERSION_CONFLICT/.test(error.message)
          ? "นัดหมายนี้เปลี่ยนแล้ว ปิดแบบฟอร์มและเปิดแก้ไขอีกครั้งเพื่อดูข้อมูลล่าสุด"
          : error instanceof Error
            ? error.message
            : "บันทึกนัดหมายไม่สำเร็จ",
      );
    }
  }

  async deleteEvent(event: Event): Promise<void> {
    if (!confirm(`ลบนัดหมาย “${event.title}” หรือไม่?`)) return;
    this.errorMessage.set(null);
    try {
      await this.eventApi.delete(event.id);
    } catch (error) {
      this.errorMessage.set(
        error instanceof Error ? error.message : "ลบนัดหมายไม่สำเร็จ",
      );
    }
  }

  async loadMore(): Promise<void> {
    try {
      await this.eventApi.loadMore();
    } catch {
      // The API service exposes the error to the page.
    }
  }

  formatTime(instant: string): string {
    return formatInstant(instant, this.timeZone(), {
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  private eventIsOnDay(event: Event, day: string): boolean {
    try {
      const { start, end } = zonedDayBounds(day, this.timeZone());
      const eventStart = Date.parse(event.start_at);
      const eventEnd = event.end_at ? Date.parse(event.end_at) : null;
      return (
        eventStart < end &&
        (eventEnd !== null ? eventEnd > start : eventStart >= start)
      );
    } catch {
      return false;
    }
  }
}
