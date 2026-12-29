import { readdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";

// Only build output and the shipped OCR engine. Never include user data.
const files = (await readdir("dist", { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile())
  .map(
    (entry) =>
      entry.parentPath.replaceAll("\\", "/").replace(/^dist/, "") +
      "/" +
      entry.name,
  )
  .filter(
    (p) =>
      /^\/(assets|ocr)\//.test(p) ||
      [
        "/index.html",
        "/privacy.html",
        "/terms.html",
        "/information.css",
        "/manifest.webmanifest",
        "/icon192.png",
        "/icon512.png",
      ].includes(p),
  )
  .sort();
if (
  !files.includes("/index.html") ||
  !files.includes("/ocr/eng.traineddata.gz")
)
  throw Error("Incomplete offline assets");
const source = await readFile("scripts/worker.js", "utf8");
const hash = createHash("sha256").update(source);
for (const path of files)
  hash.update(path).update(await readFile("dist" + path));
await writeFile(
  "dist/sw.js",
  "const version=" +
    JSON.stringify("cinema-static-" + hash.digest("hex").slice(0, 20)) +
    ";\nconst files=" +
    // Cloudflare redirects /index.html. Cache the final URL for navigations.
    JSON.stringify(files.map((path) => path === "/index.html" ? "/" : path.replace(/^\/(terms|privacy)\.html$/, "/$1"))) +
    ";\n" +
    source,
);
console.log("Offline assets", files.length);
