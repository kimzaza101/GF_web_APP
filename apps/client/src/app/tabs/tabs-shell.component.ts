import {
  Component,
  DestroyRef,
  ElementRef,
  ViewChild,
  inject,
} from "@angular/core";
import {
  IonButton,
  IonLabel,
  IonRouterOutlet,
  IonTabBar,
  IonTabButton,
  IonTabs,
} from "@ionic/angular";
import { ReminderApiService } from "../core/reminder-api.service";
import { SystemConnectivityService } from "../core/system-connectivity.service";
import { RUNTIME_CONFIG } from "../core/runtime-config";
import { Router, RouterLink, NavigationEnd } from "@angular/router";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { signal } from "@angular/core";
import { SparksIconComponent } from "../ui/sparks-icon.component";
import { MobileViewportService } from "../ui/mobile-viewport.service";
import { EditorSheetComponent } from "../ui/editor-sheet.component";
import { SparksIllustrationComponent } from "../ui/sparks-illustration.component";

@Component({
  selector: "app-tabs-shell",
  standalone: true,
  host: {
    class: "aria-shell",
    "[class.keyboard-open]": "viewport.keyboardOpen()",
  },
  imports: [
    SparksIllustrationComponent,
    RouterLink,
    SparksIconComponent,
    EditorSheetComponent,
    IonButton,
    IonLabel,
    IonRouterOutlet,
    IonTabBar,
    IonTabButton,
    IonTabs,
  ],
  template: `
    <header class="mobile-brand">
      <div class="brand-group">
        @if (viewport.mobile() && isMoreChild()) {
          <a routerLink="/more" class="brand-back" aria-label="กลับไปเพิ่มเติม"
            ><app-sparks-icon name="actions/back"
          /></a>
        } @else {
          <span class="brand-mark" aria-hidden="true"
            ><app-sparks-icon name="navigation/home-active"
          /></span>
        }
        <div>
          <strong>ARIA × Sparks</strong><small>YOUR PERSONAL SECRETARY</small>
        </div>
      </div>
      <div class="brand-actions">
        <button
          type="button"
          class="icon-button"
          [attr.aria-label]="
            reminders.due().length
              ? 'รายการแจ้งเตือน ' + reminders.due().length + ' รายการถึงเวลา'
              : 'รายการแจ้งเตือน'
          "
          (click)="notificationsOpen.set(true)"
        >
          <app-sparks-icon name="system/bell" />
          @if (reminders.due().length) {
            <i></i>
          }
        </button>
        <a
          routerLink="/settings"
          class="icon-button"
          aria-label="บัญชีและการตั้งค่า"
          ><app-sparks-icon name="system/user"
        /></a>
      </div>
    </header>
    @if (connectivity.state() === "offline") {
      <section class="connectivity-banner" role="status" aria-live="polite">
        <app-sparks-illustration name="warning" [size]="64" />
        ออฟไลน์ — คำขอที่ทำไม่สำเร็จจะไม่ถูกพักคิวไว้ในเครื่อง
      </section>
    } @else if (connectivity.state() === "api-unreachable") {
      <section class="connectivity-banner" role="status" aria-live="polite">
        ติดต่อระบบไม่ได้ — ตรวจอินเทอร์เน็ตแล้วลองใหม่
      </section>
    } @else if (connectivity.state() === "waking") {
      <section
        class="connectivity-banner waking"
        role="status"
        aria-live="polite"
      >
        <app-sparks-illustration name="sync" [size]="64" />
        กำลังปลุกระบบ — อาจใช้เวลาถึง 2 นาที
      </section>
    }
    @if (reminders.due().length > 0) {
      <section class="due-reminders" role="alert" aria-live="polite">
        @for (reminder of reminders.due().slice(0, 3); track reminder.id) {
          <div class="due-reminder">
            <span>ถึงเวลา: {{ reminder.title }}</span>
            <ion-button
              size="small"
              fill="clear"
              (click)="acknowledge(reminder.id)"
              >รับทราบ</ion-button
            >
          </div>
        }
        @if (reminders.due().length > 3) {
          <small>และอีก {{ reminders.due().length - 3 }} รายการ</small>
        }
      </section>
    }
    <ion-tabs class="main-tabs">
      <ion-router-outlet></ion-router-outlet>
      <ion-tab-bar
        slot="bottom"
        aria-label="เมนูหลัก"
        (ionTabBarChanged)="syncMoreSelection()"
      >
        <ion-tab-button tab="home" href="/home">
          <app-sparks-icon [name]="navIcon('home')" />
          <ion-label>หน้าแรก</ion-label>
        </ion-tab-button>
        <ion-tab-button tab="chat" href="/chat">
          <app-sparks-icon [name]="navIcon('chat')" />
          <ion-label>แชต</ion-label>
        </ion-tab-button>
        <ion-tab-button tab="tasks" href="/tasks">
          <app-sparks-icon [name]="navIcon('tasks')" />
          <ion-label>งาน</ion-label>
        </ion-tab-button>
        <ion-tab-button tab="calendar" href="/calendar">
          <app-sparks-icon [name]="navIcon('calendar')" />
          <ion-label>ปฏิทิน</ion-label>
        </ion-tab-button>
        <ion-tab-button class="desktop-only" tab="notes" href="/notes">
          <app-sparks-icon name="memory/pin-note" />
          <ion-label>บันทึก</ion-label>
        </ion-tab-button>
        @if (config.systemDataBackend === "local") {
          <ion-tab-button class="desktop-only" tab="memory" href="/memory">
            <app-sparks-icon name="memory/remember" />
            <ion-label>ความจำ</ion-label>
          </ion-tab-button>
        }
        @if (
          config.systemFileStorageEnabled &&
          config.systemDataBackend === "local"
        ) {
          <ion-tab-button class="desktop-only" tab="files" href="/files">
            <app-sparks-icon name="memory/file-preview" />
            <ion-label>ไฟล์</ion-label>
          </ion-tab-button>
        }
        <ion-tab-button class="desktop-only" tab="settings" href="/settings">
          <app-sparks-icon name="system/lock" />
          <ion-label>ตั้งค่า</ion-label>
        </ion-tab-button>
        <ion-tab-button
          #moreTab
          class="mobile-only"
          tab="more"
          href="/more"
          [class.more-selected]="isMoreActive()"
        >
          <app-sparks-icon [name]="navIcon('more')" /><ion-label
            >เพิ่มเติม</ion-label
          >
        </ion-tab-button>
      </ion-tab-bar>
    </ion-tabs>
    <app-editor-sheet
      [open]="notificationsOpen()"
      label="รายการแจ้งเตือน"
      (closed)="notificationsOpen.set(false)"
    >
      <section class="notifications-panel">
        <div class="notification-heading">
          <h2>การแจ้งเตือน</h2>
          <button
            type="button"
            class="icon-button"
            aria-label="ปิดการแจ้งเตือน"
            (click)="notificationsOpen.set(false)"
          >
            <app-sparks-icon name="actions/close" />
          </button>
        </div>
        @for (reminder of reminders.due(); track reminder.id) {
          <div class="notification-row">
            <app-sparks-illustration name="reminder-bell" [size]="80" /><span>{{
              reminder.title
            }}</span
            ><ion-button fill="clear" (click)="acknowledge(reminder.id)"
              >รับทราบ</ion-button
            >
          </div>
        } @empty {
          @if (reminders.error()) {
            <p role="alert">{{ reminders.error() }}</p>
            <ion-button (click)="reminders.refreshDue()"
              >ลองอีกครั้ง</ion-button
            >
          } @else {
            <img
              class="notification-empty"
              src="assets/ui/illustrations/memo.jpg"
              width="100"
              height="86"
              alt=""
            />
            <p class="notification-empty-copy">ยังไม่มีรายการเตือนที่ถึงเวลา</p>
          }
        }
        <a routerLink="/settings" (click)="notificationsOpen.set(false)"
          >จัดการการแจ้งเตือน</a
        >
      </section>
    </app-editor-sheet>
  `,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
      }
      .main-tabs {
        position: relative;
        flex: 1;
        min-height: 0;
      }
      .mobile-brand {
        display: flex;
      }
      .mobile-only {
        display: none;
      }
      ion-tab-button app-sparks-icon {
        display: none;
      }
      .icon-button,
      .brand-back {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 44px;
        min-height: 44px;
        border: 0;
        border-radius: 14px;
        background: var(--aria-surface);
        position: relative;
      }
      .icon-button i {
        width: 7px;
        height: 7px;
        position: absolute;
        top: 8px;
        right: 8px;
        background: var(--aria-primary);
        border-radius: 50%;
      }
      .notifications-panel {
        padding: 24px 18px max(28px, env(safe-area-inset-bottom));
        color: var(--aria-ink);
      }
      .notification-heading {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .notification-heading h2 {
        margin: 0;
        font-size: 21px;
      }
      .notification-row {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 12px 0;
        border-bottom: 1px solid var(--aria-line);
      }
      .notification-row span {
        flex: 1;
      }
      .notification-empty {
        display: block;
        object-fit: contain;
        margin: 24px auto 8px;
      }
      .notification-empty-copy {
        text-align: center;
        padding-bottom: 20px;
      }
      @media (max-width: 1023px) {
        :host {
          height: var(--aria-visible-height, 100%);
          bottom: auto;
        }
        .mobile-only {
          display: flex;
        }
        .desktop-only {
          display: none;
        }
        .mobile-brand {
          flex: 0 0 auto;
          align-items: center;
          justify-content: space-between;
          min-height: 64px;
          padding: max(6px, env(safe-area-inset-top))
            max(14px, env(safe-area-inset-right)) 6px
            max(14px, env(safe-area-inset-left));
          border-bottom: 1px solid var(--aria-line);
          background: var(--aria-bg);
        }
        .brand-group,
        .brand-actions {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .brand-group {
          min-width: 0;
        }
        .brand-mark {
          display: grid;
          width: 36px;
          height: 40px;
          place-items: center;
          border-radius: 13px;
          background: #f4dde4;
        }
        .brand-group strong {
          display: block;
          font-size: 16px;
          letter-spacing: -0.4px;
        }
        .brand-group small {
          display: block;
          font-size: 8px;
          letter-spacing: 1.2px;
          color: var(--aria-muted);
        }
        ion-tab-bar {
          min-height: 72px;
          padding-bottom: env(safe-area-inset-bottom);
          --background: var(--aria-surface);
          border-top: 1px solid var(--aria-line);
        }
        ion-tab-button {
          flex: 1 1 0;
          max-width: none;
          min-height: 64px;
          --color: #786775;
          --color-selected: var(--aria-primary);
          --background-focused: var(--aria-blush);
          font-size: 11px;
        }
        ion-tab-button::part(native) {
          gap: 4px;
          padding: 6px 0;
        }
        ion-tab-button app-sparks-icon {
          display: inline-flex;
          box-sizing: content-box;
          padding: 4px 10px;
          border-radius: 12px;
        }
        ion-tab-button.tab-selected app-sparks-icon,
        ion-tab-button.more-selected app-sparks-icon {
          background: var(--aria-blush);
        }
        ion-tab-button.more-selected {
          color: var(--aria-primary);
          font-weight: 700;
        }
        :host(.keyboard-open) ion-tab-bar {
          display: none;
        }
        :host .connectivity-banner {
          position: relative;
          top: auto;
          left: auto;
          right: auto;
          flex: 0 0 auto;
          padding: 8px 14px;
          border-radius: 0;
          font-size: 12px;
          box-shadow: none;
        }
        :host .due-reminders {
          position: relative;
          top: auto;
          left: auto;
          right: auto;
          flex: 0 0 auto;
          border-radius: 0;
          max-height: 126px;
          overflow: auto;
          box-shadow: none;
          font-size: 12px;
        }
      }
      .due-reminders {
        position: fixed;
        z-index: 1000;
        top: calc(env(safe-area-inset-top) + 52px);
        left: 12px;
        right: 12px;
        padding: 8px 12px;
        border-radius: 12px;
        background: var(--ion-color-warning);
        color: var(--ion-color-warning-contrast);
        box-shadow: 0 4px 18px #0003;
      }
      .due-reminder {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .due-reminder span {
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .connectivity-banner {
        position: fixed;
        z-index: 1001;
        top: calc(env(safe-area-inset-top) + 8px);
        left: 12px;
        right: 12px;
        padding: 10px 14px;
        border-radius: 12px;
        background: var(--ion-color-danger);
        color: var(--ion-color-danger-contrast);
        box-shadow: 0 4px 18px #0003;
      }
      .connectivity-banner {
        display: flex;
        align-items: center;
        gap: 10px;
        line-height: 1.6;
      }
      .connectivity-banner app-sparks-illustration {
        flex: 0 0 auto;
      }
      /* Waking a sleeping free-tier API is expected, not an error. */
      .connectivity-banner.waking {
        background: var(--aria-blush);
        color: var(--aria-ink);
        border-bottom: 1px solid var(--aria-line);
      }
    `,
  ],
})
export class TabsShellComponent {
  readonly viewport = inject(MobileViewportService);
  private readonly router = inject(Router);
  readonly currentPath = signal(this.router.url.split("?")[0]);
  readonly notificationsOpen = signal(false);
  readonly reminders = inject(ReminderApiService);
  readonly connectivity = inject(SystemConnectivityService);
  readonly config = inject(RUNTIME_CONFIG);
  private readonly destroyRef = inject(DestroyRef);
  @ViewChild("moreTab", { read: ElementRef })
  private moreTab?: ElementRef<{ selected: boolean }>;

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationEnd) {
        this.currentPath.set(event.urlAfterRedirects.split("?")[0]);
        this.syncMoreSelection();
      }
    });
    void this.reminders.refreshDue();
    void this.connectivity.check();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void this.reminders.refreshDue();
        void this.connectivity.check();
      }
    }, 60_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void this.reminders.refreshDue();
        void this.connectivity.check();
      }
    };
    const onNetworkChange = () => void this.connectivity.check();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("online", onNetworkChange);
    window.addEventListener("offline", onNetworkChange);
    this.destroyRef.onDestroy(() => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("online", onNetworkChange);
      window.removeEventListener("offline", onNetworkChange);
    });
  }

  isMoreChild(): boolean {
    return ["/notes", "/memory", "/files", "/settings"].includes(
      this.currentPath(),
    );
  }
  syncMoreSelection(): void {
    // Ionic selects the hidden child tab at window event propagation. Apply
    // the visible More tab's public selected property after that propagation.
    queueMicrotask(() => {
      if (this.moreTab)
        this.moreTab.nativeElement.selected = this.isMoreActive();
    });
  }
  isMoreActive(): boolean {
    return this.currentPath() === "/more" || this.isMoreChild();
  }
  navIcon(tab: string): string {
    return `navigation/${tab}-${(tab === "more" ? this.isMoreActive() : this.currentPath() === "/" + tab) ? "active" : "inactive"}`;
  }

  async acknowledge(id: string): Promise<void> {
    try {
      await this.reminders.markFired(id);
    } catch {
      // Keep the reminder visible so the user can retry acknowledgement.
    }
  }
}
