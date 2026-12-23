// Shared helpers: JSON responses, D1 access, Asia/Shanghai dates, auth cookie.
export const USER_ID = 1;
export const COOKIE_NAME = "els_session";
const SESSION_DAYS = 365;

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...extraHeaders },
  });
}
export function fail(status, message) {
  return json({ error: message }, status);
}
export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export function abort(status, message) { throw new HttpError(status, message); }

export async function all(db, sql, ...args) {
  const { results } = await db.prepare(sql).bind(...args).all();
  return results || [];
}
export async function first(db, sql, ...args) {
  return (await db.prepare(sql).bind(...args).first()) || null;
}
export async function run(db, sql, ...args) {
  return db.prepare(sql).bind(...args).run();
}

// --- dates in Asia/Shanghai (source app used localtime on the PC) ---
export function todayStr(offsetDays = 0) {
  const now = new Date(Date.now() + 8 * 3600 * 1000 + offsetDays * 86400 * 1000);
  return now.toISOString().slice(0, 10);
}
export function addDays(dateStr, days) {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export const NOW_SQL = "datetime('now','+8 hours')";

// --- session cookie: payload.exp + HMAC-SHA256(APP_PASSWORD-derived key) ---
const enc = new TextEncoder();
function b64url(bytes) {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function hmacKey(secret) {
  return crypto.subtle.importKey("raw", enc.encode("els-session:" + secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
export async function makeSession(secret) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  const payload = b64url(enc.encode(JSON.stringify({ u: USER_ID, exp })));
  const key = await hmacKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(payload));
  return `${payload}.${b64url(sig)}`;
}
export async function verifySession(secret, token) {
  if (!secret || !token || !token.includes(".")) return false;
  const [payload, sig] = token.split(".");
  try {
    const key = await hmacKey(secret);
    const sigBytes = Uint8Array.from(
      atob(sig.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const ok = await crypto.subtle.verify("HMAC", key, sigBytes, enc.encode(payload));
    if (!ok) return false;
    const data = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
    return data.u === USER_ID && data.exp > Math.floor(Date.now() / 1000);
  } catch { return false; }
}
export function sessionCookie(token) {
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`;
}
export function clearCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}
export function readCookie(request, name) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}
export async function isAuthed(request, env) {
  return verifySession(env.APP_PASSWORD, readCookie(request, COOKIE_NAME));
}

// --- 演示模式（只读访客）标记 ---
// 这个 cookie 只是一个「只读」标记，本身不换任何权限：写接口一律拒绝，
// 真正的登录态仍然只认上面 HMAC 签名的 els_session。
// 不加 HttpOnly 是因为前端需要读它来显示只读提示条；被伪造也只是多一些只读访客。
export const DEMO_COOKIE = "els_demo";
const DEMO_HOURS = 12;
export function isDemo(request) {
  return readCookie(request, DEMO_COOKIE) === "1";
}
export function demoCookie() {
  return `${DEMO_COOKIE}=1; Path=/; SameSite=Lax; Secure; Max-Age=${DEMO_HOURS * 3600}`;
}
export function clearDemoCookie() {
  return `${DEMO_COOKIE}=; Path=/; SameSite=Lax; Secure; Max-Age=0`;
}
// 演示模式只开放单词、语法、音标、规则四个学习模块（页面与接口共用这一份清单）
export const DEMO_HOME = "/words";
export const DEMO_PAGES = new Set([
  "/words", "/words.html",
  "/grammar", "/grammar.html", "/grammar/quiz", "/grammar-quiz", "/grammar-quiz.html",
  "/phonetics", "/phonetics.html",
  "/rules", "/rules.html",
]);

// constant-time-ish string compare for the password check
export function safeEqual(a, b) {
  const ea = enc.encode(String(a ?? "")), eb = enc.encode(String(b ?? ""));
  let diff = ea.length ^ eb.length;
  const len = Math.max(ea.length, eb.length);
  for (let i = 0; i < len; i++) diff |= (ea[i % ea.length] || 0) ^ (eb[i % eb.length] || 0);
  return diff === 0 && ea.length > 0;
}

export function toInt(value, fallback = 0) {
  if (value === null || value === undefined || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) abort(400, "参数必须是数字");
  return Math.trunc(n);
}
export async function bodyJson(request) {
  try { return (await request.json()) || {}; } catch { return {}; }
}
