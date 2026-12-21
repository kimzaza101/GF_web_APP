import { Component, inject } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { IonButton, IonSpinner } from "@ionic/angular";
import { DeviceCalendarService } from "../core/device-calendar.service";
import { ProfileApiService } from "../core/profile-api.service";

@Component({
  selector: "app-device-calendar-panel",
  standalone: true,
  imports: [FormsModule, IonButton, IonSpinner],
  template: `
    @if (sync.available) {
      <section class="device-calendar" aria-labelledby="device-calendar-title">
        <div class="sync-heading">
          <div>
            <h2 id="device-calendar-title">ปฏิทินในเครื่อง</h2>
            @if (sync.selected(); as calendar) {
              <p class="calendar-name">
                {{ calendar.name }} <small>{{ calendar.account }}</small>
              </p>
            }
          </div>
          @if (!sync.selected()) {
            <ion-button
              size="small"
              fill="outline"
              [disabled]="sync.choosing() || sync.busy()"
              (click)="sync.loadChoices()"
              >{{
                sync.choosing() ? "กำลังเปิดปฏิทิน…" : "เชื่อมปฏิทิน"
              }}</ion-button
            >
          }
        </div>
        <p class="sync-status" role="status" aria-live="polite">
          @if (sync.busy()) {
            <ion-spinner name="dots" /> กำลังซิงก์นัดหมาย…
          } @else {
            {{ sync.notice() }}
          }
        </p>
        @if (sync.choices().length) {
          <label for="device-calendar-choice"
            >เลือกปฏิทินที่จะอ่านและบันทึกนัดหมาย</label
          >
          <div class="calendar-choice">
            <select
              id="device-calendar-choice"
              [(ngModel)]="calendarId"
              [disabled]="sync.busy()"
            >
              <option value="">เลือกปฏิทิน</option>
              @for (calendar of sync.choices(); track calendar.id) {
                <option [value]="calendar.id">
                  {{ calendar.name }} · {{ calendar.account }}
                </option>
              }
            </select>
            <ion-button
              size="small"
              [disabled]="!calendarId || sync.busy()"
              (click)="sync.connect(calendarId)"
              >เริ่มซิงก์สองทาง</ion-button
            >
          </div>
        }
        @if (sync.selected()) {
          <div class="sync-actions">
            <ion-button
              size="small"
              fill="outline"
              [disabled]="sync.busy()"
              (click)="sync.sync()"
              >ซิงก์ตอนนี้</ion-button
            >
            <ion-button
              size="small"
              fill="clear"
              color="medium"
              [disabled]="sync.busy()"
              (click)="sync.disconnect()"
              >หยุดเชื่อมต่อ</ion-button
            >
          </div>
        }
        <p class="sync-help">
          เพิ่มและแก้ไขอัตโนมัติขณะเปิด ARIA และเมื่อกลับเข้าแอป · ย้อนหลัง 30
          วันถึงล่วงหน้า 1 ปี นัดที่จับคู่แล้วติดตามต่อแม้ย้ายวันออกจากช่วงนี้
        </p>
        <p class="sync-help">
          รายการทั้งวัน รวมวันเกิดที่ซ้ำทุกปี
          อ่านจากปฏิทินมือถือเพื่อแสดงผลเท่านั้น · นัดซ้ำไม่ซิงก์สองทาง ·
          การลบไม่ส่งต่อและไม่สร้างรายการที่ลบกลับ · นัดที่ไม่ระบุเวลาจบใช้เวลา
          1 ชั่วโมงในปฏิทินเครื่อง
        </p>
        @if (sync.error()) {
          <p class="sync-error" role="alert">{{ sync.error() }}</p>
        }
        @for (conflict of sync.conflicts(); track conflict.event_id) {
          <article class="sync-conflict">
            <h3>นัดนี้ถูกแก้ทั้งสองฝั่ง</h3>
            <p>เลือกข้อมูลที่จะใช้กับทั้งสองปฏิทิน</p>
            <div class="conflict-sides">
              <div>
                <strong>ARIA</strong>
                <p>{{ conflict.aria?.title }}</p>
                <small
                  >{{ time(conflict.aria?.start_at) }} –
                  {{ time(conflict.aria?.end_at) }}</small
                >
                <p>{{ conflict.aria?.location }}</p>
                <p class="conflict-description">
                  {{ conflict.aria?.description }}
                </p>
              </div>
              <div>
                <strong>ปฏิทินเครื่อง</strong>
                <p>{{ conflict.native?.title }}</p>
                <small
                  >{{ time(conflict.native?.start_at) }} –
                  {{ time(conflict.native?.end_at) }}</small
                >
                <p>{{ conflict.native?.location }}</p>
                <p class="conflict-description">
                  {{ conflict.native?.description }}
                </p>
              </div>
            </div>
            <div class="sync-actions">
              <ion-button
                size="small"
                [disabled]="sync.busy()"
                (click)="sync.sync({ conflict, side: 'aria' })"
                >ใช้ข้อมูล ARIA</ion-button
              >
              <ion-button
                size="small"
                fill="outline"
                [disabled]="sync.busy()"
                (click)="sync.sync({ conflict, side: 'device' })"
                >ใช้ข้อมูลปฏิทินเครื่อง</ion-button
              >
            </div>
          </article>
        }
      </section>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .device-calendar {
      margin: 0 0 18px;
      padding: 16px;
      border: 1px solid var(--aria-border, #dce4df);
      border-radius: 12px;
      background: var(--aria-surface, #fff);
      color: var(--aria-ink, #1d3035);
    }
    .sync-heading,
    .sync-actions,
    .calendar-choice {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .sync-heading {
      justify-content: space-between;
    }
    h2 {
      font: inherit;
      font-weight: 700;
      font-size: 1rem;
      margin: 0;
    }
    h3 {
      font-size: 0.95rem;
      margin: 0 0 6px;
    }
    p {
      margin: 6px 0;
      overflow-wrap: anywhere;
    }
    .calendar-name {
      font-size: 0.88rem;
    }
    .calendar-name small {
      display: block;
    }
    .sync-status {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 0.88rem;
    }
    ion-spinner {
      width: 22px;
      height: 22px;
      flex-shrink: 0;
    }
    .sync-help,
    small {
      font-size: 0.76rem;
      line-height: 1.6;
      color: #58646b;
    }
    .sync-help {
      margin-top: 10px;
    }
    ion-button {
      margin: 4px 0;
      min-height: 44px;
      --box-shadow: none;
    }
    label {
      display: block;
      margin-top: 12px;
      font-size: 0.84rem;
    }
    select {
      flex: 1 1 220px;
      min-width: 0;
      max-width: 100%;
      min-height: 44px;
      border: 1px solid #89929a;
      border-radius: 8px;
      background: #fff;
      color: inherit;
      font: inherit;
      padding: 8px;
    }
    .sync-error {
      color: #a4392b;
      font-size: 0.88rem;
    }
    .sync-conflict {
      margin-top: 16px;
      padding-top: 16px;
      border-top: 1px solid var(--aria-border, #dce4df);
    }
    .sync-conflict > p {
      font-size: 0.84rem;
    }
    .conflict-sides {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
      font-size: 0.84rem;
      margin: 12px 0;
    }
    .conflict-description {
      white-space: pre-wrap;
      max-height: 180px;
      overflow: auto;
    }
    @media (max-width: 380px) {
      .conflict-sides {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class DeviceCalendarPanelComponent {
  readonly sync = inject(DeviceCalendarService);
  private readonly profile = inject(ProfileApiService);
  calendarId = "";
  time(value: string | undefined): string {
    return value
      ? new Intl.DateTimeFormat("th-TH", {
          dateStyle: "short",
          timeStyle: "short",
          timeZone: this.profile.profile()?.timezone ?? "Asia/Bangkok",
        }).format(new Date(value))
      : "";
  }
}
