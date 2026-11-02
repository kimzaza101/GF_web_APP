import { inject } from "@angular/core";
import type { CanActivateFn } from "@angular/router";
import { Router } from "@angular/router";

import { AuthService } from "./auth.service";
import { RUNTIME_CONFIG } from "./runtime-config";

export const publicSignupGuard: CanActivateFn = () => {
  const config = inject(RUNTIME_CONFIG);
  if (config.publicSignupEnabled) return true;
  return inject(Router).createUrlTree(["/login"], {
    queryParams: { signupDisabled: "true" },
  });
};

export const requireAuthGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  try {
    if (await auth.getVerifiedUser()) return true;
  } catch {
    // Fail closed when Auth cannot confirm the persisted session.
  }
  return router.createUrlTree(["/login"], {
    queryParams: { returnUrl: state.url },
  });
};

export const publicOnlyGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  try {
    if (await auth.getVerifiedUser()) return router.createUrlTree(["/home"]);
  } catch {
    // Public Auth routes stay available while the Auth service is offline.
  }
  return true;
};
