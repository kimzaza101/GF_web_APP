import type { Routes } from "@angular/router";

import { requireAuthGuard, publicOnlyGuard } from "./core/auth.guard";
import { AuthCallbackPageComponent } from "./pages/auth-callback.page";
import { ForgotPasswordPageComponent } from "./pages/forgot-password.page";
import { LoginPageComponent } from "./pages/login.page";
import { PagePlaceholderComponent } from "./pages/page-placeholder.component";
import { ProfileSettingsPageComponent } from "./pages/profile-settings.page";
import { RegisterPageComponent } from "./pages/register.page";
import { ResetPasswordPageComponent } from "./pages/reset-password.page";
import { TabsShellComponent } from "./tabs/tabs-shell.component";

export const appRoutes: Routes = [
  {
    path: "auth/callback",
    component: AuthCallbackPageComponent,
  },
  {
    path: "login",
    component: LoginPageComponent,
    canActivate: [publicOnlyGuard],
  },
  {
    path: "register",
    component: RegisterPageComponent,
    canActivate: [publicOnlyGuard],
  },
  {
    path: "forgot-password",
    component: ForgotPasswordPageComponent,
    canActivate: [publicOnlyGuard],
  },
  {
    path: "reset-password",
    component: ResetPasswordPageComponent,
    canActivate: [requireAuthGuard],
  },
  {
    path: "",
    component: TabsShellComponent,
    canActivate: [requireAuthGuard],
    children: [
      { path: "", pathMatch: "full", redirectTo: "home" },
      {
        path: "home",
        component: PagePlaceholderComponent,
        data: {
          title: "หน้าแรก",
          description: "พื้นที่สรุปงานและ Virtual Companion",
        },
      },
      {
        path: "chat",
        component: PagePlaceholderComponent,
        data: {
          title: "แชต AI",
          description: "AI Chat จะเริ่มหลัง core application gates ผ่าน",
        },
      },
      {
        path: "tasks",
        component: PagePlaceholderComponent,
        data: {
          title: "งานของฉัน",
          description: "Task CRUD จะเริ่มใน phase P03",
        },
      },
      {
        path: "calendar",
        component: PagePlaceholderComponent,
        data: { title: "ปฏิทิน", description: "Calendar จะเริ่มใน phase P04" },
      },
      {
        path: "notes",
        component: PagePlaceholderComponent,
        data: { title: "บันทึก", description: "Notes จะเริ่มใน phase P04" },
      },
      {
        path: "settings",
        component: ProfileSettingsPageComponent,
      },
    ],
  },
  { path: "**", pathMatch: "full", redirectTo: "" },
];
