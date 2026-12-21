import { Component, inject } from "@angular/core";
import { IonButton, IonSpinner } from "@ionic/angular";
import { PhoneCalendarService } from "../core/phone-calendar.service";

@Component({
  selector: "app-phone-calendar-panel",
  standalone: true,
  imports: [IonButton, IonSpinner],
  template: `
    @if (shared.available && !shared.native) {
      <section class="phone-calendar" aria-labelledby="phone-calendar-heading">
        <div class="heading-row">
          <div>
            <h2 id="phone-calendar-heading">ปฏิทินเดียวกับมือถือ</h2>
            <p>
              เพิ่มและแก้นัดหมายจาก PC ได้
              มือถือจะส่งต่อการเปลี่ยนแปลงไปยังปฏิทินที่เชื่อมไว้เมื่อเปิด ARIA
            </p>
          </div>
          <ion-button
            fill="outline"
            [disabled]="shared.busy() || !!shared.view()?.pending"
            (click)="shared.refresh()"
            >ขอข้อมูลจากมือถือ</ion-button
          >
        </div>
        @if (shared.view(); as view) {
          @if (view.sources.length > 1) {
            <label for="phone-calendar-source"
              >มือถือที่ใช้แสดงรายการทั้งวัน</label
            >
            <select
              id="phone-calendar-source"
              [value]="view.device_id ?? ''"
              (change)="select($event)"
            >
              @for (source of view.sources; track source.device_id) {
                <option [value]="source.device_id">
                  {{ source.calendar_name ?? "ปฏิทินมือถือ" }} ·
                  {{ source.device_id.slice(0, 8) }}
                </option>
              }
            </select>
          }
          <p class="source-status" role="status" aria-live="polite">
            @if (shared.busy()) {
              <ion-spinner name="dots" />
            }
            @if (view.snapshot; as snapshot) {
              วันหยุดและรายการทั้งวัน · รับข้อมูลล่าสุด
              {{ time(snapshot.received_at) }}
              @if (snapshot.truncated) {
                <strong> · ข้อมูลบางส่วน เกินขอบเขตต่อรอบ</strong>
              }
            } @else {
              ยังไม่มีข้อมูลวันหยุดและรายการทั้งวันของเดือนนี้
            }
            @if (view.pending) {
              · รอมือถือส่งข้อมูล เปิด ARIA บนมือถือค้างไว้สักครู่
            }
          </p>
        } @else {
          <p class="source-status" role="status">
            {{
              shared.busy()
                ? "กำลังตรวจข้อมูลปฏิทิน…"
                : "เปิด ARIA บนมือถือเพื่อส่งรายการทั้งวันมายัง PC"
            }}
          </p>
        }
        @if (shared.error()) {
          <p class="error" role="alert">{{ shared.error() }}</p>
        }
        <p class="hint">
          วันหยุดและรายการทั้งวันแสดงจากข้อมูลล่าสุดของมือถือและอ่านอย่างเดียว
          การแก้นัดพร้อมกันจะตรวจเวอร์ชันก่อนบันทึก
        </p>
      </section>
    }
  `,
  styles: `
    .phone-calendar {
      margin-bottom: 20px;
      padding: 18px 20px;
      border: 1px solid var(--line, #dce4df);
      border-radius: 12px;
      background: var(--paper, #fbfcf8);
      color: var(--ink, #1d3035);
    }
    .heading-row {
      display: flex;
      justify-content: space-between;
      gap: 24px;
      align-items: start;
    }
    h2 {
      margin: 0 0 6px;
      font: inherit;
      font-size: 1.05rem;
      font-weight: 650;
    }
    p {
      margin: 6px 0;
      line-height: 1.6;
      font-size: 0.86rem;
      max-width: 72ch;
    }
    .source-status {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      margin-top: 12px;
    }
    .hint {
      color: #58646b;
      font-size: 0.78rem;
    }
    ion-spinner {
      width: 20px;
      height: 20px;
    }
    ion-button {
      flex-shrink: 0;
      min-height: 44px;
      margin: 0;
      --box-shadow: none;
    }
    .error {
      color: #a4392b;
    }
    label {
      display: block;
      font-size: 0.84rem;
      margin-top: 12px;
    }
    select {
      width: min(100%, 420px);
      min-height: 44px;
      font: inherit;
      color: inherit;
      border: 1px solid #89929a;
      border-radius: 6px;
      background: white;
      padding: 8px;
    }
    @media (max-width: 640px) {
      .heading-row {
        flex-direction: column;
        gap: 12px;
      }
      .phone-calendar {
        padding: 16px;
      }
    }
  `,
})
export class PhoneCalendarPanelComponent {
  readonly shared = inject(PhoneCalendarService);
  select(event: Event): void {
    void this.shared.selectSource((event.target as HTMLSelectElement).value);
  }
  time(value: string): string {
    return new Intl.DateTimeFormat("th-TH", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  }
}
