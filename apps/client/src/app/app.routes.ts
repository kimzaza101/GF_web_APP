import type { Routes } from "@angular/router";

import { CalendarPageComponent } from "./calendar/calendar.page";
import { Live2dDebugPageComponent } from "./character/live2d/live2d-debug.page";
import {
  publicSignupGuard,
  requireAuthGuard,
  requireDeviceSessionGuard,
  publicOnlyGuard,
} from "./core/auth.guard";
import { AuthCallbackPageComponent } from "./pages/auth-callback.page";
import { ForgotPasswordPageComponent } from "./pages/forgot-password.page";
import { HomePageComponent } from "./pages/home.page";
import { LoginPageComponent } from "./pages/login.page";
import { NotesPageComponent } from "./notes/notes.page";
import { ChatPageComponent } from "./pages/chat.page";
import { ProfileSettingsPageComponent } from "./pages/profile-settings.page";
import { RegisterPageComponent } from "./pages/register.page";
import { ResetPasswordPageComponent } from "./pages/reset-password.page";
import { TasksPageComponent } from "./pages/tasks.page";
import { TabsShellComponent } from "./tabs/tabs-shell.component";
import { PersonalMemoryPageComponent } from "./pages/personal-memory.page";
import { LocalFilesPageComponent } from "./pages/local-files.page";
import { MorePageComponent } from "./pages/more.page";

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
    canActivate: [publicSignupGuard, publicOnlyGuard],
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
    path: "debug/live2d",
    component: Live2dDebugPageComponent,
    canActivate: [requireAuthGuard],
  },
  {
    path: "",
    component: TabsShellComponent,
    canActivate: [requireAuthGuard],
    canActivateChild: [requireDeviceSessionGuard],
    children: [
      { path: "more", component: MorePageComponent },
      { path: "", pathMatch: "full", redirectTo: "home" },
      {
        path: "home",
        component: HomePageComponent,
      },
      {
        path: "chat",
        component: ChatPageComponent,
      },
      {
        path: "tasks",
        component: TasksPageComponent,
      },
      {
        path: "calendar",
        component: CalendarPageComponent,
      },
      {
        path: "notes",
        component: NotesPageComponent,
      },
      {
        path: "memory",
        component: PersonalMemoryPageComponent,
      },
      {
        path: "files",
        component: LocalFilesPageComponent,
      },
      {
        path: "settings",
        component: ProfileSettingsPageComponent,
      },
    ],
  },
  { path: "**", pathMatch: "full", redirectTo: "" },
];
