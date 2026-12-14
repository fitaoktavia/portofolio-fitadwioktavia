"use strict";
// Backend GitHub Portfolio: deploy this Node.js service (Render/Railway/VPS).
// Secrets are environment variables; NEVER place the GitHub token in browser code.
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 3000);
const GH_OWNER = process.env.GITHUB_OWNER || "fitaoktavia";
const GH_REPO = process.env.GITHUB_REPO || "portofolio-fitadwioktavia";
const GH_BRANCH = process.env.GITHUB_BRANCH || "main";
const GH_TOKEN = process.env.GITHUB_TOKEN || "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
// Stateless signed sessions survive Render restarts and work across instances.
// Set SESSION_SECRET in Render for a dedicated signing key. If omitted, a
// deterministic fallback is derived from the admin password and repository.
const SESSION_SECRET = process.env.SESSION_SECRET || (ADMIN_PASSWORD
  ? crypto.createHash("sha256").update(`${ADMIN_PASSWORD}|${GH_OWNER}/${GH_REPO}|portfolio-session-v1`).digest("hex")
  : "");
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
// Always allow the published GitHub Pages editor origin. Additional origins may be
// supplied through Render, but an accidental environment override cannot remove it.
const REQUIRED_ORIGINS = ["https://fitaoktavia.github.io"];
const CONFIGURED_ORIGINS = (process.env.ALLOWED_ORIGINS || "http://localhost:3000,http://127.0.0.1:3000")
  .split(",").map(v => v.trim()).filter(Boolean);
const ALLOWED_ORIGINS = [...new Set([...REQUIRED_ORIGINS, ...CONFIGURED_ORIGINS])];
const MAX_BODY = 14 * 1024 * 1024;
const ALLOWED_FOLDERS = new Set(["hero", "experience", "project", "achievement", "about"]);
const MIME = {
  ".html":"text/html; charset=utf-8", ".js":"text/javascript; charset=utf-8",
  ".css":"text/css; charset=utf-8", ".json":"application/json; charset=utf-8",
  ".jpg":"image/jpeg", ".jpeg":"image/jpeg", ".png":"image/png",
  ".gif":"image/gif", ".webp":"image/webp", ".svg":"image/svg+xml",
  ".ico":"image/x-icon", ".txt":"text/plain; charset=utf-8"
};
function sendJson(res, status, value) {
  res.writeHead(status, {"Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store"});
  res.end(JSON.stringify(value));
}
function cors(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Access-Control-Max-Age", "86400");
  }
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let chunks = [], size = 0;
    req.on("data", chunk => {
      size += chunk.length;
      if (size > MAX_BODY) { reject(new Error("Ukuran request melebihi 14 MB. Kompres gambar lalu coba lagi.")); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); }
      catch { reject(new Error("JSON request tidak valid")); }
    });
    req.on("error", reject);
  });
}
function safeName(value) {
  const raw = path.basename(String(value || "image"));
  const ext = path.extname(raw).toLowerCase();
  const stem = path.basename(raw, ext).normalize("NFKD").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70) || "image";
  return {stem, ext};
}
function requireGitHub(res) {
  if (!GH_TOKEN) { sendJson(res, 503, {error:"Backend belum dikonfigurasi: set GITHUB_TOKEN pada environment server."}); return false; }
  return true;
}
async function githubRequest(apiPath, options = {}) {
  const response = await fetch(`https://api.github.com${apiPath}`, {
    ...options,
    headers: {
      "Accept":"application/vnd.github+json",
      "Authorization":`Bearer ${GH_TOKEN}`,
      "X-GitHub-Api-Version":"2022-11-28",
      "User-Agent":"Fita-Portfolio-Editor",
      ...(options.headers || {})
    }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload.message || `GitHub API HTTP ${response.status}`;
    const error = new Error(message); error.status = response.status; throw error;
  }
  return payload;
}

function signSession(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", SESSION_SECRET).update(encoded).digest("base64url");
  return `${encoded}.${signature}`;
}
function verifySession(token) {
  if (!SESSION_SECRET || typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [encoded, suppliedSignature] = parts;
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(encoded).digest();
  let supplied;
  try { supplied = Buffer.from(suppliedSignature, "base64url"); } catch { return false; }
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return false;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    return payload && payload.sub === "portfolio-admin" && Number.isFinite(payload.exp) && payload.exp > Date.now();
  } catch { return false; }
}
function requireAdmin(req, res) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!verifySession(token)) {
    sendJson(res, 401, {error:"Sesi admin tidak valid atau kedaluwarsa. Silakan login kembali."});
    return false;
  }
  return true;
}

function encodePath(p) { return p.split("/").map(encodeURIComponent).join("/"); }
async function getFileSha(repoPath) {
  try {
    const result = await githubRequest(`/repos/${GH_OWNER}/${GH_REPO}/contents/${encodePath(repoPath)}?ref=${encodeURIComponent(GH_BRANCH)}`);
    return result.sha;
  } catch (error) { if (error.status === 404) return undefined; throw error; }
}
async function commitFile(repoPath, contentBase64, message) {
  const sha = await getFileSha(repoPath);
  const body = {message, content:contentBase64, branch:GH_BRANCH};
  if (sha) body.sha = sha;
  return githubRequest(`/repos/${GH_OWNER}/${GH_REPO}/contents/${encodePath(repoPath)}`, {
    method:"PUT", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)
  });
}
function localStatic(req, res, pathname) {
  const rel = pathname.replace(/^\/+/, "") || "portofolio.html";
  const file = path.resolve(ROOT, rel);
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end("Forbidden"); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(err.code === "ENOENT" ? 404 : 500); return res.end("File tidak ditemukan"); }
    res.writeHead(200, {"Content-Type":MIME[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control":"no-cache"});
    res.end(req.method === "HEAD" ? undefined : data);
  });
}

const server = http.createServer(async (req, res) => {
  cors(req, res);
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = decodeURIComponent(url.pathname);
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  try {
    if (req.method === "GET" && pathname === "/api/health") {
      return sendJson(res, 200, {ok:true, githubConfigured:Boolean(GH_TOKEN), adminConfigured:Boolean(ADMIN_PASSWORD), repository:`${GH_OWNER}/${GH_REPO}`, branch:GH_BRANCH});
    }
    if (req.method === "GET" && pathname === "/api/session") {
      if (!requireAdmin(req, res)) return;
      return sendJson(res, 200, {ok:true, expiresIn:SESSION_TTL_MS});
    }
    if (req.method === "POST" && pathname === "/api/login") {
      if (!ADMIN_PASSWORD) return sendJson(res, 503, {error:"ADMIN_PASSWORD belum dikonfigurasi di backend."});
      const body = await readJson(req);
      const supplied = Buffer.from(String(body.password || ""));
      const expected = Buffer.from(ADMIN_PASSWORD);
      if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
        return sendJson(res, 401, {error:"Password admin salah."});
      }
      if (!SESSION_SECRET) return sendJson(res, 503, {error:"SESSION_SECRET belum tersedia. Atur SESSION_SECRET di environment Render."});
      const expiresAt = Date.now() + SESSION_TTL_MS;
      const token = signSession({sub:"portfolio-admin", iat:Date.now(), exp:expiresAt});
      return sendJson(res, 200, {ok:true, token, expiresIn:SESSION_TTL_MS, expiresAt});
    }
    if (((req.method === "POST" && (pathname === "/api/save" || pathname === "/api/upload")) || (req.method === "DELETE" && pathname === "/api/delete-image")) && !requireAdmin(req, res)) return;
    if (req.method === "GET" && pathname === "/api/index") {
      if (!requireGitHub(res)) return;
      const file = await githubRequest(`/repos/${GH_OWNER}/${GH_REPO}/contents/index.html?ref=${encodeURIComponent(GH_BRANCH)}`);
      if (file.encoding !== "base64") return sendJson(res, 502, {error:"GitHub tidak mengembalikan index.html sebagai Base64."});
      return sendJson(res, 200, {html:Buffer.from(file.content.replace(/\n/g, ""), "base64").toString("utf8"), sha:file.sha});
    }
    if (req.method === "POST" && pathname === "/api/save") {
      if (!requireGitHub(res)) return;
      const body = await readJson(req);
      if (typeof body.html !== "string" || !/^\s*<!doctype html/i.test(body.html)) return sendJson(res, 400, {error:"Konten index.html tidak valid."});
      const result = await commitFile("index.html", Buffer.from(body.html, "utf8").toString("base64"), "Update portfolio content from editor");
      return sendJson(res, 200, {saved:true, commit:result.commit && result.commit.sha, message:"index.html berhasil di-commit. GitHub Pages akan deploy otomatis."});
    }
    if (req.method === "POST" && pathname === "/api/upload") {
      if (!requireGitHub(res)) return;
      const body = await readJson(req);
      if (!ALLOWED_FOLDERS.has(body.folder) || typeof body.data !== "string") return sendJson(res, 400, {error:"Folder atau data gambar tidak valid."});
      const match = body.data.match(/^data:(image\/(?:jpeg|png|gif|webp|svg\+xml));base64,([A-Za-z0-9+/=\r\n]+)$/);
      if (!match) return sendJson(res, 400, {error:"Format gambar tidak didukung. Gunakan JPG, PNG, GIF, WEBP, atau SVG."});
      const extByType = {"image/jpeg":".jpg", "image/png":".png", "image/gif":".gif", "image/webp":".webp", "image/svg+xml":".svg"};
      const {stem} = safeName(body.fileName);
      const fileName = `${stem}-${Date.now()}${extByType[match[1]]}`;
      const repoPath = `documentation/${body.folder}/${fileName}`;
      const binary = Buffer.from(match[2].replace(/\s/g, ""), "base64");
      if (!binary.length) return sendJson(res, 400, {error:"File gambar kosong."});
      await commitFile(repoPath, binary.toString("base64"), `Upload ${fileName} to documentation/${body.folder}`);
      return sendJson(res, 201, {url:repoPath, path:repoPath, message:"Gambar berhasil disimpan sebagai file asli di repository."});
    }
    if (req.method === "DELETE" && pathname === "/api/delete-image") {
      if (!requireGitHub(res)) return;
      const body = await readJson(req);
      const repoPath = String(body.path || "").replace(/^\/+/, "");
      const allowedPath = /^documentation\/(hero|experience|project|achievement|about)\/[a-zA-Z0-9._-]+\.(jpg|jpeg|png|gif|webp|svg)$/i;
      if (!allowedPath.test(repoPath) || repoPath.includes("..")) return sendJson(res, 400, {error:"Path gambar tidak valid atau berada di luar folder dokumentasi."});
      const sha = await getFileSha(repoPath);
      if (!sha) return sendJson(res, 404, {error:"File gambar tidak ditemukan di repository GitHub."});
      await githubRequest(`/repos/${GH_OWNER}/${GH_REPO}/contents/${encodePath(repoPath)}`, {
        method:"DELETE", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({message:`Delete ${path.basename(repoPath)} from portfolio`, sha, branch:GH_BRANCH})
      });
      return sendJson(res, 200, {deleted:true, path:repoPath, message:"File gambar berhasil dihapus dari GitHub."});
    }
    if (req.method === "GET" || req.method === "HEAD") return localStatic(req, res, pathname);
    return sendJson(res, 405, {error:"Method not allowed"});
  } catch (error) {
    console.error(error);
    const status = error.status && error.status >= 400 && error.status < 600 ? error.status : 500;
    return sendJson(res, status, {error:error.message || "Terjadi kesalahan pada server."});
  }
});
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Portfolio API running on port ${PORT}`);
  console.log(`Repository: ${GH_OWNER}/${GH_REPO} (${GH_BRANCH})`);
  if (!GH_TOKEN) console.warn("WARNING: GITHUB_TOKEN belum diatur. API GitHub belum aktif.");
});
