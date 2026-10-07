import { Component } from "@angular/core";
import {
  IonLabel,
  IonRouterOutlet,
  IonTabBar,
  IonTabButton,
  IonTabs,
} from "@ionic/angular";

@Component({
  selector: "app-tabs-shell",
  standalone: true,
  imports: [IonLabel, IonRouterOutlet, IonTabBar, IonTabButton, IonTabs],
  template: `
    <ion-tabs>
      <ion-router-outlet></ion-router-outlet>
      <ion-tab-bar slot="bottom" aria-label="เมนูหลัก">
        <ion-tab-button tab="home" href="/home">
          <ion-label>หน้าแรก</ion-label>
        </ion-tab-button>
        <ion-tab-button tab="chat" href="/chat">
          <ion-label>แชต</ion-label>
        </ion-tab-button>
        <ion-tab-button tab="tasks" href="/tasks">
          <ion-label>งาน</ion-label>
        </ion-tab-button>
        <ion-tab-button tab="calendar" href="/calendar">
          <ion-label>ปฏิทิน</ion-label>
        </ion-tab-button>
        <ion-tab-button tab="notes" href="/notes">
          <ion-label>บันทึก</ion-label>
        </ion-tab-button>
        <ion-tab-button tab="settings" href="/settings">
          <ion-label>ตั้งค่า</ion-label>
        </ion-tab-button>
      </ion-tab-bar>
    </ion-tabs>
  `,
})
export class TabsShellComponent {}
