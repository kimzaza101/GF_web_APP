const bcrypt = require("bcryptjs");

const adminUser = process.env.NODE_RED_ADMIN_USER;
const adminPassword = process.env.NODE_RED_ADMIN_PASSWORD;
const credentialSecret = process.env.NODE_RED_CREDENTIAL_SECRET;

if (!adminUser || !adminPassword || !credentialSecret) {
  throw new Error("Node-RED local admin secrets are missing; run start-local.ps1");
}

module.exports = {
  uiPort: 1880,
  uiHost: "127.0.0.1",
  userDir: process.env.NODE_RED_USER_DIR,
  flowFile: process.env.NODE_RED_FLOW_FILE,
  credentialSecret,
  adminAuth: {
    type: "credentials",
    users: [{
      username: adminUser,
      password: bcrypt.hashSync(adminPassword, 12),
      permissions: "*",
    }],
  },
  httpAdminCookieOptions: { sameSite: "strict" },
  telemetry: { enabled: false, updateNotification: false },
  diagnostics: { enabled: false, ui: false },
  runtimeState: { enabled: false, ui: false },
  editorTheme: { projects: { enabled: false } },
  functionExternalModules: false,
  functionGlobalContext: {
    fetch: globalThis.fetch.bind(globalThis),
    AbortSignal: globalThis.AbortSignal,
    Buffer: require("node:buffer").Buffer,
    URL: globalThis.URL,
  },
  httpRequestTimeout: 120_000,
  logging: { console: { level: "info" } },
};
