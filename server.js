"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 3000);
const ALLOWED_FOLDERS = new Set([
  "hero",
  "experience",
  "project",
  "achievement",
  "about",
]);
const MAX_BODY = 30 * 1024 * 1024;
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

function json(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = "",
      size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error("Payload terlalu besar (maksimum 30 MB)"));
        req.destroy();
        return;
      }
      body += chunk.toString("utf8");
    });
    req.on("end", () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error("Format JSON request tidak valid"));
      }
    });
    req.on("error", reject);
  });
}
function safeFileName(value) {
  const name = path
    .basename(String(value || "image"))
    .replace(/[^a-zA-Z0-9._-]/g, "-");
  return name.replace(/\.[^.]+$/, "") || "image";
}
function insideRoot(file) {
  return file === ROOT || file.startsWith(ROOT + path.sep);
}

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  } catch {
    return json(res, 400, { error: "URL tidak valid" });
  }
  const pathname = decodeURIComponent(url.pathname);

  if (req.method === "GET" && pathname === "/api/index") {
    return fs.readFile(path.join(ROOT, "index.html"), "utf8", (err, html) =>
      err
        ? json(res, 500, { error: "Tidak dapat membaca index.html" })
        : json(res, 200, { html }),
    );
  }

  if (req.method === "POST" && pathname === "/api/save") {
    try {
      const body = await readJson(req);
      if (
        typeof body.html !== "string" ||
        !/^\s*<!doctype html/i.test(body.html)
      )
        return json(res, 400, { error: "Konten HTML tidak valid atau kosong" });
      const target = path.join(ROOT, "index.html");
      const temp = target + ".tmp";
      fs.writeFileSync(temp, body.html, "utf8");
      fs.renameSync(temp, target);
      return json(res, 200, {
        saved: true,
        message: "index.html berhasil diperbarui",
      });
    } catch (err) {
      return json(res, 500, { error: err.message });
    }
  }

  if (req.method === "POST" && pathname === "/api/upload") {
    try {
      const body = await readJson(req);
      if (!ALLOWED_FOLDERS.has(body.folder) || typeof body.data !== "string")
        return json(res, 400, { error: "Folder atau data gambar tidak valid" });
      const match = body.data.match(
        /^data:(image\/(?:jpeg|png|gif|webp|svg\+xml));base64,([A-Za-z0-9+/=\r\n]+)$/,
      );
      if (!match)
        return json(res, 400, { error: "Format gambar tidak didukung" });
      const ext = {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/gif": ".gif",
        "image/webp": ".webp",
        "image/svg+xml": ".svg",
      }[match[1]];
      const folder = path.join(ROOT, "documentation", body.folder);
      fs.mkdirSync(folder, { recursive: true });
      const file = `${safeFileName(body.fileName)}-${Date.now()}${ext}`;
      fs.writeFileSync(
        path.join(folder, file),
        Buffer.from(match[2].replace(/\s/g, ""), "base64"),
      );
      return json(res, 200, { url: `documentation/${body.folder}/${file}` });
    } catch (err) {
      return json(res, 500, { error: err.message });
    }
  }

  if (req.method !== "GET" && req.method !== "HEAD")
    return json(res, 405, { error: "Method not allowed" });
  let relative = pathname.replace(/^\/+/, "");
  if (!relative) relative = "portofolio.html";
  const file = path.resolve(ROOT, relative);
  if (!insideRoot(file)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(err.code === "ENOENT" ? 404 : 500, {
        "Content-Type": "text/plain; charset=utf-8",
      });
      return res.end("File tidak ditemukan");
    }
    res.writeHead(200, {
      "Content-Type":
        MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    res.end(req.method === "HEAD" ? undefined : data);
  });
});
server.listen(PORT, "127.0.0.1", () => {
  console.log(`Editor lokal : http://localhost:${PORT}/portofolio.html`);
  console.log(`Website      : http://localhost:${PORT}/index.html`);
});
