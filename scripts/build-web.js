const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "www");
const files = [
  "index.html",
  "styles.css",
  "script.js",
  "ui.js",
  "time-utils.js",
  "docx-export.js",
  "manifest.webmanifest",
  "sw.js",
  "icons/ojt-clock-180.png",
  "icons/ojt-clock-192.png",
  "icons/ojt-clock-512.png",
  "icons/ojt-clock.svg",
];

fs.rmSync(output, { recursive: true, force: true });
for (const file of files) {
  const source = path.join(root, file);
  const target = path.join(output, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
}
