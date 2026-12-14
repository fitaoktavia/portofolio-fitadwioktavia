const http = require("http");
const fs = require("fs");
const path = require("path");

const root = __dirname;
const port = Number(process.env.PORT || 3000);
const allowedFolders = new Set(["hero", "experience", "project", "achievement", "about"]);
const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml"
};

function sendJson(response, status, value) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  response.end(JSON.stringify(value));
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", chunk => {
      body += chunk;
      if (body.length > 30 * 1024 * 1024) {
        reject(new Error("Payload too large"));
        request.destroy();
      }
    });
    request.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(error);
      }
    });
  });
}

function safeTextFileName(name) {
  const base = path.basename(name || "").replace(/[^a-zA-Z0-9._-]/g, "-");
  return base || `image-${Date.now()}.png`;
}

const server = http.createServer(async (request, response) => {
  const requestUrl = new URL(request.url, `http://${request.headers.host || "localhost"}`);

  if (request.method === "GET" && requestUrl.pathname === "/api/index") {
    fs.readFile(path.join(root, "index.html"), "utf8", (error, html) => {
      if (error) return sendJson(response, 500, { error: "Cannot read index.html" });
      sendJson(response, 200, { html });
    });
    return;
  }

  if (request.method === "POST" && requestUrl.pathname === "/api/save") {
    try {
      const body = await readJson(request);
      if (typeof body.html !== "string") return sendJson(response, 400, { error: "HTML content is required" });
      const tempPath = path.join(root, "index.html.save.tmp");
      fs.writeFileSync(tempPath, body.html, "utf8");
      fs.renameSync(tempPath, path.join(root, "index.html"));
      sendJson(response, 200, { saved: true });
    } catch (error) {
      sendJson(response, 500, { error: error.message });
    }
    return;
  }

  if (request.method === "POST" && requestUrl.pathname === "/api/upload") {
    try {
      const body = await readJson(request);
      if (!allowedFolders.has(body.folder) || typeof body.data !== "string") {
        return sendJson(response, 400, { error: "Invalid folder or image data" });
      }
      const match = body.data.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (!match) return sendJson(response, 400, { error: "Invalid base64 image" });
      const extensionByType = {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/gif": ".gif",
        "image/webp": ".webp",
        "image/svg+xml": ".svg"
      };
      const extension = extensionByType[match[1]] || ".png";
      const fileName = safeTextFileName(body.fileName).replace(/\.[^.]+$/, "") + "-" + Date.now() + extension;
      const folderPath = path.join(root, "documentation", body.folder);
      fs.mkdirSync(folderPath, { recursive: true });
      fs.writeFileSync(path.join(folderPath, fileName), Buffer.from(match[2], "base64"));
      sendJson(response, 200, { url: `documentation/${body.folder}/${fileName}` });
    } catch (error) {
      sendJson(response, 500, { error: error.message });
    }
    return;
  }

  const pathname = decodeURIComponent(requestUrl.pathname === "/" ? "/portofolio.html" : requestUrl.pathname);
  const filePath = path.normalize(path.join(root, pathname.replace(/^[/\\]+/, "")));
  if (filePath !== root && !filePath.startsWith(root + path.sep)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }
  fs.readFile(filePath, (error, data) => {
    if (error) {
      response.writeHead(404);
      response.end("Not found");
      return;
    }
    response.writeHead(200, {
      "Content-Type": mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    response.end(data);
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Portfolio editor: http://127.0.0.1:${port}/portofolio.html`);
  console.log(`Portfolio page: http://127.0.0.1:${port}/index.html`);
});
