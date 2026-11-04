import { Component } from "@angular/core";
import { IonApp, IonRouterOutlet } from "@ionic/angular";
import { AppUpdateNoticeComponent } from "./ui/app-update-notice.component";

@Component({
  selector: "app-root",
  standalone: true,
  imports: [IonApp, IonRouterOutlet, AppUpdateNoticeComponent],
  template: `<ion-app>
    <ion-router-outlet></ion-router-outlet>
    <app-update-notice />
  </ion-app>`,
})
export class AppComponent {}
