const http = require("node:http");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { Readable } = require("node:stream");

let blobSdk = null;
try {
  blobSdk = require("@vercel/blob");
} catch {
  blobSdk = null;
}

const IS_VERCEL = Boolean(process.env.VERCEL);
const BLOB_DB_PATHNAME = "lumina-db.json";
function hasBlobStore() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN && blobSdk);
}
const ROOT_DIR = __dirname;
const STORAGE_DIR = IS_VERCEL ? path.join(os.tmpdir(), "lumina-storage") : path.join(ROOT_DIR, "storage");
const UPLOADS_DIR = IS_VERCEL ? path.join(os.tmpdir(), "lumina-uploads") : path.join(ROOT_DIR, "uploads");
const DB_PATH = path.join(STORAGE_DIR, "db.json");
const SECRET_PATH = path.join(STORAGE_DIR, ".session-secret");

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || "0.0.0.0";
const MAX_UPLOAD_BYTES = 60 * 1024 * 1024; // 60 MB
const MAX_JSON_BYTES = 1024 * 1024; // 1 MB

const DEFAULT_OWNER_EMAIL = (process.env.HOST_EMAIL || "kpphotography2205@gmail.com").toLowerCase();
const DEFAULT_OWNER_PASSWORD = process.env.HOST_PASSWORD || "siri1122";
const DEFAULT_OWNER_NAME = process.env.HOST_NAME || "Aarav Mehta";

const ALLOWED_IMAGE_TYPES = new Map([
  ["image/jpeg", ".jpg"],
  ["image/jpg", ".jpg"],
  ["image/png", ".png"],
  ["image/webp", ".webp"],
  ["image/gif", ".gif"],
  ["image/svg+xml", ".svg"],
]);

const ALLOWED_IMAGE_EXTS = new Map([
  [".jpg", { ext: ".jpg", mime: "image/jpeg" }],
  [".jpeg", { ext: ".jpg", mime: "image/jpeg" }],
  [".png", { ext: ".png", mime: "image/png" }],
  [".webp", { ext: ".webp", mime: "image/webp" }],
  [".gif", { ext: ".gif", mime: "image/gif" }],
  [".svg", { ext: ".svg", mime: "image/svg+xml" }],
]);

const ALLOWED_VIDEO_TYPES = new Map([
  ["video/mp4", ".mp4"],
  ["video/webm", ".webm"],
  ["video/quicktime", ".mov"],
  ["video/ogg", ".ogv"],
]);

const ALLOWED_VIDEO_EXTS = new Map([
  [".mp4", { ext: ".mp4", mime: "video/mp4" }],
  [".m4v", { ext: ".mp4", mime: "video/mp4" }],
  [".webm", { ext: ".webm", mime: "video/webm" }],
  [".mov", { ext: ".mov", mime: "video/quicktime" }],
  [".ogv", { ext: ".ogv", mime: "video/ogg" }],
]);

const MIME_BY_EXT = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".ogv": "video/ogg",
  ".ico": "image/x-icon",
};

const BLOCKED_TOP_PREFIXES = new Set([
  "storage",
  "backend",
  "android",
  "docs",
  "node_modules",
  ".git",
  ".vscode",
]);

const BLOCKED_EXACT_FILES = new Set([
  "server.js",
  "package.json",
  "package-lock.json",
  "readme.md",
]);

let sessionSecret = "";
const revokedTokens = new Set();
const loginAttempts = new Map();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 8;

function getClientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) return fwd.split(",")[0].trim();
  return req.socket?.remoteAddress || "unknown";
}

function checkRateLimit(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now - entry.windowStart > LOGIN_WINDOW_MS) {
    return { allowed: true };
  }
  if (entry.count >= MAX_LOGIN_ATTEMPTS) {
    return { allowed: false, retryMinutes: Math.ceil((LOGIN_WINDOW_MS - (now - entry.windowStart)) / 60000) };
  }
  return { allowed: true };
}

function recordFailedLogin(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now - entry.windowStart > LOGIN_WINDOW_MS) {
    loginAttempts.set(ip, { count: 1, windowStart: now });
  } else {
    entry.count += 1;
  }
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  const [salt, expectedHex] = String(stored || "").split(":");
  if (!salt || !expectedHex) return false;
  const actual = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function signToken(payload) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const data = `${header}.${body}`;
  const sig = crypto.createHmac("sha256", sessionSecret).update(data).digest("base64url");
  return `${data}.${sig}`;
}

function verifyToken(token) {
  if (!token || revokedTokens.has(token)) return null;
  const parts = String(token).split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const data = `${header}.${body}`;
  const expectedSig = crypto.createHmac("sha256", sessionSecret).update(data).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

const FIXED_STUDIO = {
  name: "KP Photography",
  tagline: "Light, Intimacy & Unscripted Frames",
  eyebrow: "Fine Art Photography & Cinema",
  description:
    "An editorial photography and motion studio crafting tactile, light-driven stories for weddings, portraits, and cultural commissions.",
  phone: "7842668741",
  email: "kpphotography2205@gmail.com",
  location: "Indiranagar, Bengaluru · Available Worldwide",
  hours: "Tue – Sun · 10:00 AM – 7:30 PM",
  instagram: "@kp.photography",
  logoUrl: "images/kp-logo.png",
  stats: [
    { num: "7+", label: "Years in Craft" },
    { num: "420+", label: "Stories Archived" },
    { num: "4.9", label: "Client Rating" },
    { num: "35mm", label: "Analog & Digital" },
  ],
};

function createInitialDb() {
  const now = new Date().toISOString();
  return {
    studio: FIXED_STUDIO,
    users: [
      {
        id: "owner-1",
        name: DEFAULT_OWNER_NAME,
        email: DEFAULT_OWNER_EMAIL,
        role: "owner",
        passwordHash: hashPassword(DEFAULT_OWNER_PASSWORD),
        createdAt: now,
      },
    ],
    media: [
      {
        id: "seed-photo-1",
        type: "photo",
        title: "Window Light Study IV",
        category: "Portraits",
        camera: "85mm · f/1.4 · ISO 160",
        caption: "Intimate studio portrait sculpted by soft north-facing daylight.",
        url: "images/hero-studio.jpg",
        seeded: true,
        createdAt: now,
      },
      {
        id: "seed-photo-2",
        type: "photo",
        title: "Golden Meadow & Wildflowers",
        category: "Portraits",
        camera: "50mm · f/1.8 · ISO 100",
        caption: "Sun-drenched golden-hour frame with natural film warmth.",
        url: "images/gallery-portrait.jpg",
        seeded: true,
        createdAt: now,
      },
      {
        id: "seed-photo-3",
        type: "photo",
        title: "Silhouette at Dusk",
        category: "Weddings",
        camera: "35mm · f/1.4 · ISO 200",
        caption: "Quiet couple silhouette framed against the fading horizon.",
        url: "images/gallery-wedding.jpg",
        seeded: true,
        createdAt: now,
      },
      {
        id: "seed-photo-4",
        type: "photo",
        title: "Alpine Estate Architecture",
        category: "Editorial",
        camera: "35mm · f/5.6 · ISO 100",
        caption: "Destination architecture study surrounded by misty evergreen ridges.",
        url: "images/gallery-editorial.jpg",
        seeded: true,
        createdAt: now,
      },
      {
        id: "seed-photo-5",
        type: "photo",
        title: "Stage Lights & Encore",
        category: "Events",
        camera: "50mm · f/1.4 · ISO 1600",
        caption: "Atmospheric live event documentary under dramatic stage beams.",
        url: "images/gallery-event.jpg",
        seeded: true,
        createdAt: now,
      },
      {
        id: "seed-photo-6",
        type: "photo",
        title: "Analog Craft · Zeiss Ikon",
        category: "Editorial",
        camera: "50mm · f/2.0 · ISO 400",
        caption: "Our beloved 35mm rangefinder resting between studio sessions.",
        url: "images/studio-about.jpg",
        seeded: true,
        createdAt: now,
      },
      {
        id: "seed-video-1",
        type: "video",
        title: "Botanical Light — Macro Motion Study",
        category: "Editorial Film",
        camera: "4K · 24fps · Natural Light",
        caption: "A slow-cinema visual poem exploring subtle motion, shadow, and warm bloom.",
        url: "media/reel-atelier.mp4",
        mimeType: "video/mp4",
        seeded: true,
        createdAt: now,
      },
    ],
    enquiries: [
      {
        id: "enq-seed-1",
        name: "Meera & Kabir",
        phone: "+91 98112 44019",
        address: "Taj Lake Palace Courtyard, Udaipur",
        eventType: "Wedding",
        notes: "Intimate two-day celebration.",
        status: "booked",
        createdAt: now,
      },
    ],
  };
}

let dbCache = null;

function normalizeDbShape(parsed) {
  const initial = createInitialDb();
  const db = parsed && typeof parsed === "object" ? parsed : initial;
  db.studio = FIXED_STUDIO;
  if (!Array.isArray(db.users) || !db.users.length) db.users = initial.users;
  if (!Array.isArray(db.media)) db.media = initial.media;
  if (!Array.isArray(db.enquiries)) db.enquiries = initial.enquiries;
  return db;
}

function syncOwnerCredentials(db) {
  const owner = db.users.find((u) => u.role === "owner");
  if (!owner) return false;
  let changed = false;
  if ((process.env.HOST_EMAIL || owner.email === "studio@luminaatelier.com") && owner.email !== DEFAULT_OWNER_EMAIL) {
    owner.email = DEFAULT_OWNER_EMAIL;
    changed = true;
  }
  if (process.env.HOST_NAME && owner.name !== DEFAULT_OWNER_NAME) {
    owner.name = DEFAULT_OWNER_NAME;
    changed = true;
  }
  if ((process.env.HOST_PASSWORD || verifyPassword("Atelier@2026", owner.passwordHash)) && !verifyPassword(DEFAULT_OWNER_PASSWORD, owner.passwordHash)) {
    owner.passwordHash = hashPassword(DEFAULT_OWNER_PASSWORD);
    changed = true;
  }
  return changed;
}

async function readBlobDb() {
  const { blobs } = await blobSdk.list({ prefix: BLOB_DB_PATHNAME, limit: 5 });
  const match = blobs.find((b) => b.pathname === BLOB_DB_PATHNAME);
  if (!match) return null;
  const res = await fetch(`${match.url}${match.url.includes("?") ? "&" : "?"}t=${Date.now()}`, {
    cache: "no-store",
  });
  if (!res.ok) return null;
  return await res.json();
}

async function reloadDb() {
  if (hasBlobStore()) {
    try {
      const remote = await readBlobDb();
      if (remote) {
        dbCache = normalizeDbShape(remote);
        if (syncOwnerCredentials(dbCache)) await saveDb();
        return dbCache;
      }
    } catch (err) {
      console.error("Blob DB read failed, using fallback:", err.message);
    }
  }
  if (dbCache) return dbCache;
  try {
    const raw = await fsp.readFile(DB_PATH, "utf8");
    dbCache = normalizeDbShape(JSON.parse(raw));
  } catch {
    dbCache = createInitialDb();
    await saveDb();
  }
  if (syncOwnerCredentials(dbCache)) await saveDb();
  return dbCache;
}

async function ensureStorage() {
  await fsp.mkdir(STORAGE_DIR, { recursive: true });
  await fsp.mkdir(UPLOADS_DIR, { recursive: true });

  if (process.env.SESSION_SECRET) {
    sessionSecret = process.env.SESSION_SECRET.trim();
  } else if (IS_VERCEL) {
    sessionSecret = crypto
      .createHash("sha256")
      .update(`${DEFAULT_OWNER_EMAIL}:${DEFAULT_OWNER_PASSWORD}:lumina-vercel`)
      .digest("hex");
  } else {
    try {
      sessionSecret = (await fsp.readFile(SECRET_PATH, "utf8")).trim();
    } catch {
      sessionSecret = crypto.randomBytes(32).toString("hex");
      await fsp.writeFile(SECRET_PATH, sessionSecret, "utf8");
    }
  }

  if (hasBlobStore()) {
    const remote = await readBlobDb().catch(() => null);
    if (remote) {
      dbCache = normalizeDbShape(remote);
      if (syncOwnerCredentials(dbCache)) await saveDb();
    } else {
      dbCache = createInitialDb();
      await saveDb();
    }
    return;
  }

  try {
    const raw = await fsp.readFile(DB_PATH, "utf8");
    dbCache = normalizeDbShape(JSON.parse(raw));
  } catch {
    dbCache = createInitialDb();
    await saveDb();
  }
  if (syncOwnerCredentials(dbCache)) await saveDb();
}

async function saveDb() {
  const serialized = JSON.stringify(dbCache, null, 2);
  if (hasBlobStore()) {
    await blobSdk.put(BLOB_DB_PATHNAME, serialized, {
      access: "public",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
      cacheControlMaxAge: 0,
    });
    return;
  }
  const tmpPath = `${DB_PATH}.tmp`;
  await fsp.writeFile(tmpPath, serialized, "utf8");
  await fsp.rename(tmpPath, DB_PATH);
}

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

function getAuthUser(req) {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  const payload = verifyToken(token);
  if (!payload) return null;
  const user = dbCache.users.find((u) => u.id === payload.sub);
  if (!user) return null;
  return { token, user };
}

function requireOwner(req, res) {
  const auth = getAuthUser(req);
  if (!auth || auth.user.role !== "owner") {
    sendJson(res, 401, { error: "Owner authentication required." });
    return null;
  }
  return auth;
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_JSON_BYTES) {
      throw Object.assign(new Error("Request payload too large."), { status: 413 });
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error("Invalid JSON body."), { status: 400 });
  }
}

async function readMultipartForm(req) {
  const contentLength = Number(req.headers["content-length"] || 0);
  if (contentLength > MAX_UPLOAD_BYTES) {
    throw Object.assign(new Error("Uploaded file exceeds the 60 MB limit."), { status: 413 });
  }
  const webRequest = new Request(`http://localhost${req.url}`, {
    method: req.method,
    headers: req.headers,
    body: Readable.toWeb(req),
    duplex: "half",
  });
  return webRequest.formData();
}

function isSafeHttpUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

async function saveUploadedFile(file, allowedMap, allowedExts, prefix) {
  if (!file || typeof file.arrayBuffer !== "function") {
    throw Object.assign(new Error("Invalid uploaded file."), { status: 400 });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw Object.assign(new Error("File size exceeds 60 MB limit."), { status: 413 });
  }
  let mime = (file.type || "").toLowerCase();
  let ext = allowedMap.get(mime);
  if (!ext && file.name) {
    const extInfo = allowedExts.get(path.extname(file.name).toLowerCase());
    if (extInfo) {
      ext = extInfo.ext;
      mime = extInfo.mime;
    }
  }
  if (!ext) {
    throw Object.assign(new Error(`Unsupported file type: ${mime || file.name || "unknown"}`), { status: 400 });
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  const filename = `${prefix}-${Date.now()}-${crypto.randomBytes(5).toString("hex")}${ext}`;
  if (hasBlobStore()) {
    const uploaded = await blobSdk.put(`uploads/${filename}`, buffer, {
      access: "public",
      contentType: mime,
      addRandomSuffix: false,
    });
    return { url: uploaded.url, mimeType: mime };
  }
  const fullPath = path.join(UPLOADS_DIR, filename);
  await fsp.writeFile(fullPath, buffer);
  return { url: `/uploads/${filename}`, mimeType: mime };
}

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method.toUpperCase();

  // Studio public config (fixed permanently)
  if (pathname === "/api/studio" && method === "GET") {
    return sendJson(res, 200, FIXED_STUDIO);
  }

  if (pathname === "/api/studio" && method === "PUT") {
    return sendJson(res, 403, { error: "Studio name, logo, and contact details are fixed permanently." });
  }

  // Reload latest shared state on Blob-backed Vercel deployments
  if (hasBlobStore() && pathname !== "/api/studio") {
    await reloadDb();
  }

  // Auth routes
  if (pathname === "/api/auth/login" && method === "POST") {
    const ip = getClientIp(req);
    const limit = checkRateLimit(ip);
    if (!limit.allowed) {
      return sendJson(res, 429, {
        error: `Too many failed sign-in attempts. Try again in ${limit.retryMinutes} minute(s).`,
      });
    }
    const body = await readJsonBody(req);
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const user = dbCache.users.find((u) => u.email.toLowerCase() === email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      recordFailedLogin(ip);
      return sendJson(res, 401, { error: "Invalid studio email or password." });
    }
    loginAttempts.delete(ip);
    const token = signToken({
      sub: user.id,
      role: user.role,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });
    return sendJson(res, 200, {
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
      persistentStorage: !IS_VERCEL || hasBlobStore(),
    });
  }

  if (pathname === "/api/auth/change-password" && method === "POST") {
    const auth = requireOwner(req, res);
    if (!auth) return;
    const body = await readJsonBody(req);
    const currentPassword = String(body.currentPassword || "");
    const newPassword = String(body.newPassword || "");
    if (!verifyPassword(currentPassword, auth.user.passwordHash)) {
      return sendJson(res, 401, { error: "Current password is incorrect." });
    }
    if (newPassword.length < 8) {
      return sendJson(res, 400, { error: "New password must be at least 8 characters." });
    }
    auth.user.passwordHash = hashPassword(newPassword);
    await saveDb();
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === "/api/auth/logout" && method === "POST") {
    const auth = getAuthUser(req);
    if (auth) revokedTokens.add(auth.token);
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === "/api/auth/me" && method === "GET") {
    const auth = getAuthUser(req);
    if (!auth) return sendJson(res, 401, { error: "Not authenticated." });
    const { id, name, email, role } = auth.user;
    return sendJson(res, 200, {
      user: { id, name, email, role },
      persistentStorage: !IS_VERCEL || hasBlobStore(),
    });
  }

  // Media routes
  if (pathname === "/api/media" && method === "GET") {
    const typeFilter = urlObj.searchParams.get("type");
    const catFilter = urlObj.searchParams.get("category");
    let items = [...dbCache.media];
    if (typeFilter) items = items.filter((item) => item.type === typeFilter);
    if (catFilter && catFilter.toLowerCase() !== "all") {
      items = items.filter((item) => (item.category || "").toLowerCase() === catFilter.toLowerCase());
    }
    items.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return sendJson(res, 200, items);
  }

  if (pathname === "/api/media" && method === "POST") {
    if (!requireOwner(req, res)) return;
    const contentType = req.headers["content-type"] || "";

    let type = "photo";
    let title = "";
    let category = "";
    let camera = "";
    let caption = "";
    let mediaUrl = "";
    let mimeType = "";
    let file = null;

    if (contentType.includes("multipart/form-data")) {
      const form = await readMultipartForm(req);
      type = String(form.get("type") || "photo").trim().toLowerCase();
      title = String(form.get("title") || "").trim();
      category = String(form.get("category") || "").trim();
      camera = String(form.get("camera") || "").trim();
      caption = String(form.get("caption") || "").trim();
      mediaUrl = String(form.get("url") || "").trim();
      const maybeFile = form.get("file");
      if (maybeFile && typeof maybeFile === "object" && maybeFile.size > 0) {
        file = maybeFile;
      }
    } else {
      const body = await readJsonBody(req);
      type = String(body.type || "photo").trim().toLowerCase();
      title = String(body.title || "").trim();
      category = String(body.category || "").trim();
      camera = String(body.camera || "").trim();
      caption = String(body.caption || "").trim();
      mediaUrl = String(body.url || "").trim();
    }

    if (type !== "photo" && type !== "video") {
      return sendJson(res, 400, { error: "Media type must be 'photo' or 'video'." });
    }

    let finalUrl = "";
    if (file) {
      const allowed = type === "photo" ? ALLOWED_IMAGE_TYPES : ALLOWED_VIDEO_TYPES;
      const allowedExts = type === "photo" ? ALLOWED_IMAGE_EXTS : ALLOWED_VIDEO_EXTS;
      const saved = await saveUploadedFile(file, allowed, allowedExts, type);
      finalUrl = saved.url;
      mimeType = saved.mimeType;
    } else if (mediaUrl) {
      if (!isSafeHttpUrl(mediaUrl)) {
        return sendJson(res, 400, { error: "External media URL must start with http:// or https://." });
      }
      finalUrl = mediaUrl;
    } else {
      return sendJson(res, 400, { error: "Please select a photo or video file to upload." });
    }

    const derivedName = file && file.name
      ? path.basename(file.name, path.extname(file.name)).replace(/[-_]+/g, " ").trim()
      : "";
    const finalTitle = (title || derivedName || (type === "photo" ? "Studio Photo" : "Studio Video")).slice(0, 120);

    const item = {
      id: `media-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      type,
      title: finalTitle,
      category: (category || (type === "photo" ? "Gallery" : "Film")).slice(0, 60),
      camera: camera.slice(0, 80),
      caption: caption.slice(0, 260),
      url: finalUrl,
      mimeType: mimeType || (type === "video" ? "video/mp4" : undefined),
      seeded: false,
      createdAt: new Date().toISOString(),
    };

    dbCache.media.unshift(item);
    await saveDb();
    return sendJson(res, 201, item);
  }

  if (pathname.startsWith("/api/media/") && method === "DELETE") {
    if (!requireOwner(req, res)) return;
    const id = decodeURIComponent(pathname.slice("/api/media/".length));
    const index = dbCache.media.findIndex((m) => m.id === id);
    if (index === -1) {
      return sendJson(res, 404, { error: "Media item not found." });
    }
    const [removed] = dbCache.media.splice(index, 1);
    if (removed && !removed.seeded && typeof removed.url === "string") {
      if (removed.url.startsWith("/uploads/")) {
        const filePath = path.join(UPLOADS_DIR, path.basename(removed.url));
        fsp.unlink(filePath).catch(() => {});
      } else if (hasBlobStore() && removed.url.startsWith("https://")) {
        blobSdk.del(removed.url).catch(() => {});
      }
    }
    await saveDb();
    return sendJson(res, 200, { deleted: id });
  }

  // Enquiries routes
  if (pathname === "/api/enquiries" && method === "POST") {
    const body = await readJsonBody(req);
    const name = String(body.name || "").trim();
    const phone = String(body.phone || "").trim();
    const address = String(body.address || "").trim();
    const email = String(body.email || "").trim();
    const eventType = String(body.eventType || "").trim();
    const eventDate = String(body.eventDate || "").trim();
    const pkg = String(body.package || "").trim();
    const notes = String(body.notes || "").trim();

    if (name.length < 2) {
      return sendJson(res, 400, { error: "Please enter your full name." });
    }
    if (phone.replace(/\D/g, "").length < 6) {
      return sendJson(res, 400, { error: "Please enter a valid contact number." });
    }
    if (address.length < 3) {
      return sendJson(res, 400, { error: "Please enter the event address." });
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return sendJson(res, 400, { error: "Please provide a valid email address." });
    }

    const enquiry = {
      id: `enq-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      name: name.slice(0, 100),
      phone: phone.slice(0, 40),
      address: address.slice(0, 240),
      email: email.slice(0, 120),
      eventType: eventType.slice(0, 60),
      eventDate: eventDate.slice(0, 40),
      package: pkg.slice(0, 80),
      notes: notes.slice(0, 1000),
      status: "new",
      createdAt: new Date().toISOString(),
    };

    dbCache.enquiries.unshift(enquiry);
    await saveDb();
    return sendJson(res, 201, enquiry);
  }

  if (pathname === "/api/enquiries" && method === "GET") {
    if (!requireOwner(req, res)) return;
    const list = [...dbCache.enquiries].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return sendJson(res, 200, list);
  }

  if (pathname.startsWith("/api/enquiries/") && method === "PATCH") {
    if (!requireOwner(req, res)) return;
    const id = decodeURIComponent(pathname.slice("/api/enquiries/".length));
    const body = await readJsonBody(req);
    const status = String(body.status || "").trim().toLowerCase();
    if (!["new", "contacted", "booked", "archived"].includes(status)) {
      return sendJson(res, 400, { error: "Invalid enquiry status." });
    }
    const item = dbCache.enquiries.find((e) => e.id === id);
    if (!item) return sendJson(res, 404, { error: "Enquiry not found." });
    item.status = status;
    await saveDb();
    return sendJson(res, 200, item);
  }

  if (pathname.startsWith("/api/enquiries/") && method === "DELETE") {
    if (!requireOwner(req, res)) return;
    const id = decodeURIComponent(pathname.slice("/api/enquiries/".length));
    const idx = dbCache.enquiries.findIndex((e) => e.id === id);
    if (idx === -1) return sendJson(res, 404, { error: "Enquiry not found." });
    dbCache.enquiries.splice(idx, 1);
    await saveDb();
    return sendJson(res, 200, { deleted: id });
  }

  return sendJson(res, 404, { error: "API route not found." });
}

async function serveStatic(req, res, pathname) {
  let relPath = decodeURIComponent(pathname);
  if (relPath === "/") relPath = "/index.html";
  const cleanRel = relPath.replace(/^\/+/, "");
  if (!cleanRel) return sendJson(res, 404, { error: "Not found" });

  const lowerSegments = cleanRel.toLowerCase().split("/");
  if (lowerSegments.some((seg) => seg.startsWith("."))) {
    return sendJson(res, 403, { error: "Forbidden" });
  }
  if (BLOCKED_TOP_PREFIXES.has(lowerSegments[0])) {
    return sendJson(res, 403, { error: "Forbidden" });
  }
  if (lowerSegments.length === 1 && BLOCKED_EXACT_FILES.has(lowerSegments[0])) {
    return sendJson(res, 403, { error: "Forbidden" });
  }

  let fullPath;
  if (cleanRel.toLowerCase().startsWith("uploads/")) {
    fullPath = path.resolve(UPLOADS_DIR, path.basename(cleanRel));
    if (!fullPath.startsWith(UPLOADS_DIR + path.sep)) {
      return sendJson(res, 403, { error: "Forbidden" });
    }
  } else {
    fullPath = path.resolve(ROOT_DIR, cleanRel);
    if (!fullPath.startsWith(ROOT_DIR + path.sep)) {
      return sendJson(res, 403, { error: "Forbidden" });
    }
  }

  let stat;
  try {
    stat = await fsp.stat(fullPath);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("404 Not Found");
    return;
  }

  if (stat.isDirectory()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("404 Not Found");
    return;
  }

  const ext = path.extname(fullPath).toLowerCase();
  const contentType = MIME_BY_EXT[ext] || "application/octet-stream";

  // Support Range requests for video streaming
  const rangeHeader = req.headers.range;
  if (rangeHeader && (contentType.startsWith("video/") || contentType.startsWith("audio/"))) {
    const match = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader);
    if (match) {
      const start = Number(match[1]);
      const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
      if (start < stat.size && start <= end) {
        res.writeHead(206, {
          "Content-Range": `bytes ${start}-${end}/${stat.size}`,
          "Accept-Ranges": "bytes",
          "Content-Length": end - start + 1,
          "Content-Type": contentType,
        });
        fs.createReadStream(fullPath, { start, end }).pipe(res);
        return;
      }
    }
  }

  res.writeHead(200, {
    "Content-Type": contentType,
    "Content-Length": stat.size,
    "Accept-Ranges": "bytes",
  });
  if (req.method.toUpperCase() === "HEAD") {
    res.end();
    return;
  }
  fs.createReadStream(fullPath).pipe(res);
}

let initPromise = null;
function initOnce() {
  if (!initPromise) {
    initPromise = ensureStorage();
  }
  return initPromise;
}

async function appHandler(req, res) {
  try {
    await initOnce();
    const urlObj = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    const rewrittenPath = urlObj.searchParams.get("__path");
    if (rewrittenPath) {
      urlObj.pathname = rewrittenPath.startsWith("/") ? rewrittenPath : `/${rewrittenPath}`;
      urlObj.searchParams.delete("__path");
    }
    if (urlObj.pathname.startsWith("/api/")) {
      await handleApi(req, res, urlObj);
      return;
    }
    await serveStatic(req, res, urlObj.pathname);
  } catch (err) {
    const status = err.status || 500;
    sendJson(res, status, { error: err.message || "Internal server error." });
  }
}

if (require.main === module) {
  initOnce()
    .then(() => {
      const server = http.createServer(appHandler);
      server.listen(PORT, HOST, () => {
        console.log(`KP Photography server running at http://localhost:${PORT}`);
        console.log(`Host Portal login: ${DEFAULT_OWNER_EMAIL} / ${DEFAULT_OWNER_PASSWORD}`);
      });
    })
    .catch((err) => {
      console.error("Failed to start server:", err);
      process.exit(1);
    });
}

module.exports = appHandler;
