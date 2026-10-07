import { Component, inject } from "@angular/core";
import { ActivatedRoute, RouterLink } from "@angular/router";
import {
  IonButton,
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonCardTitle,
  IonContent,
  IonHeader,
  IonTitle,
  IonToolbar,
} from "@ionic/angular";

@Component({
  selector: "app-page-placeholder",
  standalone: true,
  imports: [
    IonButton,
    IonCard,
    IonCardContent,
    IonCardHeader,
    IonCardTitle,
    IonContent,
    IonHeader,
    IonTitle,
    IonToolbar,
    RouterLink,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ title }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <main class="placeholder-page">
        <ion-card class="placeholder-card">
          <ion-card-header>
            <ion-card-title>{{ title }}</ion-card-title>
          </ion-card-header>
          <ion-card-content>
            <p class="placeholder-note">{{ description }}</p>
            <p class="placeholder-note">
              นี่คือ route placeholder ของ P01
              ยังไม่มีการอ่านหรือเขียนข้อมูลจริง
            </p>
            <div class="auth-links">
              <ion-button routerLink="/home" fill="solid"
                >กลับหน้าแรก</ion-button
              >
              <ion-button routerLink="/login" fill="outline"
                >เข้าสู่ระบบ</ion-button
              >
              <ion-button routerLink="/register" fill="outline"
                >สมัครสมาชิก</ion-button
              >
            </div>
          </ion-card-content>
        </ion-card>
      </main>
    </ion-content>
  `,
})
export class PagePlaceholderComponent {
  private readonly route = inject(ActivatedRoute);
  readonly title = String(
    this.route.snapshot.data["title"] ?? "AI Personal Secretary",
  );
  readonly description = String(
    this.route.snapshot.data["description"] ?? "Application bootstrap shell",
  );
}
