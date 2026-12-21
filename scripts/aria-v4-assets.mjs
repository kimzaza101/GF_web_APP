import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const root = process.cwd();
const reference = path.join(root, "docs/reference/aria-v4/mobile-v4.html");
const html = fs.readFileSync(reference, "utf8");
const destination = path.join(root, "apps/client/src/assets/ui");
fs.mkdirSync(destination, { recursive: true });
fs.cpSync(
  "ARIA_Sparks_SVG_Icons_P0_P1/src/assets/ui/icons",
  path.join(destination, "icons"),
  { recursive: true },
);
fs.mkdirSync("docs/reference/aria-v4", { recursive: true });
const illustrations = [];
for (const match of html.matchAll(
  /["']?(\w+)["']?:\s*['"]data:image\/([^;]+);base64,([^'"]+)/g,
)) {
  const [, name, type, base64] = match;
  const bytes = Buffer.from(base64, "base64");
  const relative = `illustrations/${name}.${type === "jpeg" ? "jpg" : type}`;
  fs.mkdirSync(path.dirname(path.join(destination, relative)), {
    recursive: true,
  });
  fs.writeFileSync(path.join(destination, relative), bytes);
  illustrations.push({
    name,
    path: `assets/ui/${relative}`,
    bytes: bytes.length,
    sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
    provenance: "Exact embedded image bytes from supplied HTML; no new artwork",
  });
}
fs.writeFileSync(
  path.join(destination, "illustrations.json"),
  JSON.stringify(illustrations, null, 2) + "\n",
);
const statusSheet = path.join(root, "09fa21ff-dc76-460b-951e-50ba0dc989c2.png");
if (fs.existsSync(statusSheet)) {
  const bytes = fs.readFileSync(statusSheet);
  fs.writeFileSync(
    path.join(destination, "illustrations/notification-status-sheet.png"),
    bytes,
  );
  fs.writeFileSync(
    path.join(destination, "status-sheet.json"),
    JSON.stringify(
      {
        source: path.basename(statusSheet),
        asset: "assets/ui/illustrations/notification-status-sheet.png",
        width: bytes.readUInt32BE(16),
        height: bytes.readUInt32BE(20),
        bytes: bytes.length,
        sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
        provenance:
          "Original user PNG, byte-identical; CSS regions, no generated images",
        concepts: 16,
      },
      null,
      2,
    ) + "\n",
  );
}
console.log(JSON.stringify({ illustrations, htmlBytes: html.length }, null, 2));
