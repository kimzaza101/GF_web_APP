import angular from "angular-eslint";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      ".cache/**",
      ".angular/**",
      "apps/client/android/**",
    ],
  },
  {
    files: ["**/*.ts"],
    extends: [
      ...tseslint.configs.recommended,
      ...angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
  },
  {
    files: ["apps/api/**/*.ts"],
    rules: {
      // NestJS uses constructor injection; Angular's migration rule does not apply here.
      "@angular-eslint/prefer-inject": "off",
    },
  },
  {
    files: ["**/*.html"],
    extends: [...angular.configs.templateRecommended],
  },
  {
    files: ["**/*.mjs"],
    extends: [...tseslint.configs.recommended],
  },
  {
    files: ["api/**/*.js"],
    extends: [...tseslint.configs.recommended],
    languageOptions: {
      globals: {
        AbortSignal: "readonly",
        TextEncoder: "readonly",
        URL: "readonly",
        fetch: "readonly",
        process: "readonly",
      },
    },
  },
);
