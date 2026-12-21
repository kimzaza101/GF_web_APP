import { Component, inject } from "@angular/core";
import { RouterLink } from "@angular/router";
import { IonContent, IonHeader, IonTitle, IonToolbar } from "@ionic/angular";
import { RUNTIME_CONFIG } from "../core/runtime-config";
import { DeviceSessionService } from "../core/device-session.service";
import { ProfileApiService } from "../core/profile-api.service";
import { SparksIconComponent } from "../ui/sparks-icon.component";
import { SparksIllustrationComponent } from "../ui/sparks-illustration.component";

@Component({
  selector: "app-more-page",
  standalone: true,
  imports: [
    SparksIllustrationComponent,
    RouterLink,
    IonContent,
    IonHeader,
    IonTitle,
    IonToolbar,
    SparksIconComponent,
  ],
  template: `
    <ion-header
      ><ion-toolbar><ion-title>เพิ่มเติม</ion-title></ion-toolbar></ion-header
    >
    <ion-content
      ><main class="more-page">
        <h1>พื้นที่ของคุณ</h1>
        <p class="intro">รวมทุกอย่างที่สำคัญไว้ตรงนี้</p>
        <a class="account-strip" routerLink="/settings">
          <span class="menu-icon"
            ><app-sparks-icon name="system/paired-device"
          /></span>
          <span
            ><strong>{{
              profiles.profile()?.display_name || "My Personal Secretary"
            }}</strong
            ><small>{{
              devices.paired()
                ? "จับคู่กับเครื่องหลักแล้ว"
                : "จัดการบัญชีและอุปกรณ์"
            }}</small></span
          >
          <app-sparks-icon name="actions/chevron-right" />
        </a>
        <h2>เครื่องมือและข้อมูล</h2>
        <nav class="more-menu" aria-label="เครื่องมือและข้อมูล">
          <a routerLink="/notes"
            ><span class="menu-icon"
              ><app-sparks-icon name="memory/pin-note" /></span
            ><span
              ><strong>บันทึก</strong
              ><small>เก็บไอเดีย ความคิด และโน้ตส่วนตัว</small></span
            ><app-sparks-icon name="actions/chevron-right"
          /></a>
          @if (config.systemDataBackend === "local") {
            <a routerLink="/memory"
              ><span class="menu-icon lavender"
                ><app-sparks-icon name="memory/remember" /></span
              ><span
                ><strong>ความจำ AI</strong
                ><small>ตรวจสอบความจำและความยินยอมของคุณ</small></span
              ><app-sparks-icon name="actions/chevron-right"
            /></a>
          }
          @if (
            config.systemFileStorageEnabled &&
            config.systemDataBackend === "local"
          ) {
            <a routerLink="/files"
              ><span class="menu-icon gold"
                ><app-sparks-icon name="memory/file-preview" /></span
              ><span
                ><strong>ไฟล์ของฉัน</strong
                ><small>เอกสารและข้อมูลส่วนตัว</small></span
              ><app-sparks-icon name="actions/chevron-right"
            /></a>
          }
          <a routerLink="/settings"
            ><span class="menu-icon cyan"
              ><app-sparks-icon name="system/lock" /></span
            ><span
              ><strong>ตั้งค่า</strong
              ><small>บัญชี อุปกรณ์ และการแจ้งเตือน</small></span
            ><app-sparks-icon name="actions/chevron-right"
          /></a>
        </nav>
        <p class="privacy-note">
          <app-sparks-illustration
            name="info"
            [size]="64"
          />คุณเป็นผู้เลือกสิ่งที่ Sparks จดจำ จัดการความยินยอมได้ในหน้าความจำ
          AI
        </p>
        <p class="signature">ARIA × Sparks · Rose & Ribbon</p>
      </main></ion-content
    >
  `,
  styles: `
    .more-page {
      max-width: 760px;
      margin: auto;
      padding: 24px 18px;
    }
    h1 {
      font-size: 26px;
      margin: 0 0 4px;
      font-weight: 800;
    }
    h2 {
      font-size: 16px;
      margin: 26px 0 12px;
    }
    .intro,
    small {
      color: var(--aria-muted);
      line-height: 1.6;
    }
    .intro {
      margin-top: 0;
      font-size: 14px;
    }
    .account-strip,
    .more-menu {
      background: var(--aria-surface);
      border: 1px solid var(--aria-line);
      border-radius: 18px;
    }
    a {
      color: inherit;
      text-decoration: none;
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 16px 14px;
      min-height: 76px;
    }
    a > span:nth-child(2) {
      flex: 1;
      min-width: 0;
    }
    strong,
    small {
      display: block;
      overflow-wrap: anywhere;
    }
    strong {
      font-size: 15px;
    }
    small {
      font-size: 12px;
      margin-top: 3px;
    }
    .account-strip {
      margin-top: 20px;
    }
    .menu-icon {
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      flex: 0 0 auto;
      border-radius: 14px;
      background: var(--aria-blush);
    }
    .lavender {
      background: #f1e9f4;
    }
    .gold {
      background: #f8f0e5;
    }
    .cyan {
      background: #e6f4f7;
    }
    .more-menu a + a {
      border-top: 1px solid var(--aria-line);
    }
    a:focus-visible {
      outline: 2px solid var(--aria-primary);
      outline-offset: 2px;
    }
    .privacy-note {
      display: flex;
      align-items: start;
      gap: 10px;
      padding: 14px;
      background: var(--aria-blush);
      border-radius: 14px;
      font-size: 13px;
      line-height: 1.7;
      margin-top: 24px;
    }
    .signature {
      text-align: center;
      font-size: 12px;
      color: var(--aria-muted);
      padding-top: 12px;
    }
  `,
})
export class MorePageComponent {
  readonly config = inject(RUNTIME_CONFIG);
  readonly devices = inject(DeviceSessionService);
  readonly profiles = inject(ProfileApiService);
}
