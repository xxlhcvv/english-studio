// Protect HTML pages: unauthenticated visitors go to /login.
// Static assets and /api/* (which does its own auth) pass through.
import { isAuthed } from "./_lib/util.js";

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);
  const path = url.pathname;
  if (path.startsWith("/api/") || path.startsWith("/static/") ||
      path === "/login" || path === "/login.html" || path === "/favicon.ico") {
    return next();
  }
  if (await isAuthed(request, env)) return next();
  const loc = "/login?next=" + encodeURIComponent(path + url.search);
  return new Response(null, { status: 303, headers: { location: loc } });
}
