// Protect HTML pages: unauthenticated visitors go to /login.
// Static assets and /api/* (which does its own auth) pass through.
// Demo visitors (read-only) only get the words / grammar / phonetics / rules modules;
// any other page bounces back to /words with a hint.
import { isAuthed, isDemo, DEMO_HOME, DEMO_PAGES } from "./_lib/util.js";

const OPEN_PATHS = ["/login", "/login.html", "/favicon.ico"];

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (path.startsWith("/api/") || path.startsWith("/static/") || OPEN_PATHS.includes(path)) {
    return next();
  }
  if (isDemo(request)) {
    if (DEMO_PAGES.has(path)) return next();
    return new Response(null, { status: 303, headers: { location: DEMO_HOME + "?demo=closed" } });
  }
  if (await isAuthed(request, env)) return next();
  const loc = "/login?next=" + encodeURIComponent(path + url.search);
  return new Response(null, { status: 303, headers: { location: loc } });
}
