import { Component, type OnInit, inject, signal } from "@angular/core";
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
  formatInstant,
  getDateKeyAt,
  zonedDateTimeToIso,
} from "../calendar/calendar-time.js";
import { EventApiService } from "../core/event-api.service";
import { NoteApiService } from "../core/note-api.service";
import { ProfileApiService } from "../core/profile-api.service";

@Component({
  selector: "app-home-page",
  standalone: true,
  imports: [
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
        <section class="welcome-panel">
          <p class="eyebrow">ผู้ช่วยส่วนตัวของคุณ</p>
          <h1>วางแผนวันให้เบาขึ้น</h1>
          <p>ดูนัดหมายที่กำลังจะมาถึง และกลับไปต่อจากบันทึกล่าสุด</p>
        </section>

        <div class="summary-grid">
          <section
            class="summary-card calendar-summary"
            aria-labelledby="upcoming-title"
          >
            <div class="card-heading">
              <div>
                <p class="eyebrow">7 วันข้างหน้า</p>
                <h2 id="upcoming-title">นัดหมายใกล้ถึง</h2>
              </div>
              <span class="summary-number">{{ eventApi.events().length }}</span>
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
                @for (event of eventApi.events().slice(0, 3); track event.id) {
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
                <p class="eyebrow">พื้นที่ความคิด</p>
                <h2 id="recent-notes-title">บันทึกล่าสุด</h2>
              </div>
              <span class="summary-number note-mark" aria-hidden="true">✳</span>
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
  readonly eventApi = inject(EventApiService);
  readonly noteApi = inject(NoteApiService);
  private readonly profileApi = inject(ProfileApiService);
  readonly timeZone = signal("Asia/Bangkok");

  async ngOnInit(): Promise<void> {
    try {
      const profile = await this.profileApi.load();
      this.timeZone.set(profile.timezone);
    } catch {
      // The profile's configured default is Asia/Bangkok.
    }
    const today = getDateKeyAt(new Date(), this.timeZone());
    const startAt = zonedDateTimeToIso(`${today}T00:00`, this.timeZone());
    const endAt = zonedDateTimeToIso(
      `${addDaysToDateKey(today, 7)}T00:00`,
      this.timeZone(),
    );
    await Promise.allSettled([
      this.eventApi.loadEvents(startAt, endAt),
      this.noteApi.loadNotes("", 3),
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
