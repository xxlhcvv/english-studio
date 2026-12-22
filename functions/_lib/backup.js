// Database backup/restore on Cloudflare D1. D1 has no local filesystem, so
// the Flask version's .db file copy (services/backup.py + the three backup
// routes in api/settings.py) becomes a downloadable .sql dump of every table
// (schema from sqlite_master + INSERTs), and restore executes an uploaded
// .sql dump. There is no server-side backup folder or before-restore
// snapshot file; backupList/backupRestore say so in their payloads.
import { all, first, abort } from "./util.js";

const MAX_RESTORE_BYTES = 20 * 1024 * 1024;
const SQLITE_HEADER = "SQLite format 3\u0000";
// Internal bookkeeping, not user data or word-bank tables: SQLite's own,
// D1's (_cf_*), and wrangler's migration ledger.
const INTERNAL_TABLE = /^(sqlite_|_cf_|d1_migrations$)/;

function stampShanghai() {
  // Source app used localtime on the PC (Asia/Shanghai).
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, "0");
  return {
    file: `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
      `-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`,
    human: d.toISOString().slice(0, 19).replace("T", " "),
  };
}

const quoteIdent = (name) => '"' + String(name).replace(/"/g, '""') + '"';

function sqlLiteral(value) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "NULL"; // SQLite stores NaN as NULL
    return String(value);
  }
  if (typeof value === "bigint") return value.toString();
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    const bytes = value instanceof ArrayBuffer
      ? new Uint8Array(value)
      : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    return "X'" + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("") + "'";
  }
  return "'" + String(value).replace(/'/g, "''") + "'";
}

async function buildBackupSql(db) {
  const tables = (await all(db,
    `SELECT name, sql FROM sqlite_master
     WHERE type = 'table' AND sql IS NOT NULL ORDER BY rowid`))
    .filter((t) => !INTERNAL_TABLE.test(t.name));
  const extras = (await all(db,
    `SELECT type, name, tbl_name, sql FROM sqlite_master
     WHERE type IN ('index', 'trigger', 'view') AND sql IS NOT NULL
     ORDER BY rowid`))
    .filter((x) => !INTERNAL_TABLE.test(x.name) && !INTERNAL_TABLE.test(x.tbl_name));

  const stamp = stampShanghai();
  const lines = [
    "-- 英语学习工作台备份（Cloudflare D1 SQL 导出）",
    `-- 导出时间：${stamp.human}（Asia/Shanghai）`,
    "-- 恢复方式：在设置页上传本文件，或用 sqlite3 导入空库。",
    "PRAGMA foreign_keys=OFF;",
    "",
  ];

  // Tables come out in creation order, which is FK-dependency order in this
  // schema; drops go in reverse so a restore over a live database is safe
  // even where PRAGMA foreign_keys=OFF is a no-op (D1).
  for (const t of [...tables].reverse()) {
    lines.push(`DROP TABLE IF EXISTS ${quoteIdent(t.name)};`);
  }
  lines.push("");
  for (const t of tables) lines.push(t.sql.trim() + ";");
  lines.push("");

  for (const t of tables) {
    const cols = (await all(db,
      "SELECT name FROM pragma_table_info(?) ORDER BY cid", t.name))
      .map((c) => c.name);
    if (!cols.length) continue;
    const rows = await all(db, `SELECT * FROM ${quoteIdent(t.name)}`);
    if (!rows.length) continue;
    const head = `INSERT INTO ${quoteIdent(t.name)} ` +
      `(${cols.map(quoteIdent).join(", ")}) VALUES `;
    // Multi-row INSERTs, chunked to stay well under D1's statement limit.
    let tuples = [], size = head.length;
    const flush = () => {
      if (tuples.length) lines.push(head + tuples.join(",\n") + ";");
      tuples = []; size = head.length;
    };
    for (const row of rows) {
      const tuple = "(" + cols.map((c) => sqlLiteral(row[c])).join(", ") + ")";
      if (tuples.length && (size + tuple.length > 40000 || tuples.length >= 100)) flush();
      tuples.push(tuple);
      size += tuple.length + 2;
    }
    flush();
  }

  if (extras.length) {
    lines.push("");
    for (const x of extras) lines.push(x.sql.trim() + ";");
  }
  lines.push("", "PRAGMA foreign_keys=ON;", "");
  return { sql: lines.join("\n"), stamp: stamp.file };
}

export async function backupExport(db) {
  const { sql, stamp } = await buildBackupSql(db);
  const filename = `英语学习工作台-备份-${stamp}.sql`;
  return new Response(sql, {
    headers: {
      "content-type": "application/sql; charset=utf-8",
      "content-disposition":
        "attachment; filename*=UTF-8''" + encodeURIComponent(filename),
    },
  });
}

export async function backupList(db) {
  return {
    items: [],
    folder: "Cloudflare D1（无本地备份目录）",
    keep: 0,
    snapshot_keep: 0,
    note: "云端版没有服务器本地备份目录，也不会自动备份。" +
      "请点「导出备份」把 .sql 文件下载到本地保存；恢复时上传该 .sql 文件即可。",
  };
}

// Split a SQL dump into statements. A small state machine so semicolons
// inside strings, quoted identifiers and comments don't split, and comments
// are dropped. CREATE TRIGGER bodies contain semicolons, so those only end
// at their closing END;.
function splitSql(text) {
  const stmts = [];
  let buf = "", i = 0;
  const n = text.length;
  const isTrigger = () => /^\s*CREATE\s+(TEMP\s+|TEMPORARY\s+)?TRIGGER\b/i.test(buf);
  while (i < n) {
    const c = text[i], next = text[i + 1] || "";
    if (c === "'" || c === '"' || c === "`") {
      // Quoted string/identifier; a doubled quote is an escaped quote.
      let j = i + 1;
      while (j < n) {
        if (text[j] === c) {
          if (text[j + 1] === c) { j += 2; continue; }
          j += 1;
          break;
        }
        j += 1;
      }
      buf += text.slice(i, j);
      i = j;
    } else if (c === "[") {
      const j = text.indexOf("]", i + 1);
      const end = j === -1 ? n : j + 1;
      buf += text.slice(i, end);
      i = end;
    } else if (c === "-" && next === "-") {
      const j = text.indexOf("\n", i);
      i = j === -1 ? n : j;
      buf += " ";
    } else if (c === "/" && next === "*") {
      const j = text.indexOf("*/", i + 2);
      i = j === -1 ? n : j + 2;
      buf += " ";
    } else if (c === ";") {
      // Trigger body: only the END matching its BEGIN (CASE..END pairs
      // inside don't count) terminates the statement.
      const opens = isTrigger() ? (buf.match(/\b(BEGIN|CASE)\b/gi) || []).length : 0;
      const closes = opens ? (buf.match(/\bEND\b/gi) || []).length : 0;
      if (opens && !(/\bEND\s*$/i.test(buf) && closes >= opens)) {
        buf += c;
        i += 1;
        continue;
      }
      if (buf.trim()) stmts.push(buf.trim());
      buf = "";
      i += 1;
    } else {
      buf += c;
      i += 1;
    }
  }
  if (buf.trim()) stmts.push(buf.trim());
  return stmts;
}

const DB_FILE_MESSAGE =
  "这是旧版 .db 二进制备份，云端版无法直接恢复。" +
  "请先在旧版导出，或在云端设置页点「导出备份」下载 .sql 备份后上传 .sql 文件。";

async function readUploadText(request) {
  const contentType = request.headers.get("content-type") || "";
  let bytes, filename = "";
  if (contentType.includes("multipart/form-data")) {
    let form;
    try { form = await request.formData(); } catch { abort(400, "请先选择备份文件（.sql）"); }
    const file = form.get("file");
    if (!file || typeof file === "string" || !file.name) {
      abort(400, "请先选择备份文件（.sql）");
    }
    filename = file.name;
    if (filename.toLowerCase().endsWith(".db")) abort(400, DB_FILE_MESSAGE);
    if (file.size > MAX_RESTORE_BYTES) abort(400, "备份文件过大（上限 20MB）");
    bytes = new Uint8Array(await file.arrayBuffer());
  } else {
    const declared = Number(request.headers.get("content-length") || 0);
    if (declared > MAX_RESTORE_BYTES) abort(400, "备份文件过大（上限 20MB）");
    bytes = new Uint8Array(await request.arrayBuffer());
  }
  if (bytes.length > MAX_RESTORE_BYTES) abort(400, "备份文件过大（上限 20MB）");
  if (!bytes.length) abort(400, "请先选择备份文件（.sql）");

  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    abort(400, DB_FILE_MESSAGE);
  }
  if (text.startsWith(SQLITE_HEADER) || text.includes("\u0000")) {
    abort(400, DB_FILE_MESSAGE);
  }
  return text.replace(/^\ufeff/, "");
}

// Restore executes the uploaded dump verbatim, so it overwrites the whole
// database — the same semantics as the Flask version replacing the .db
// file. This is the feature itself and only reachable by the logged-in
// user uploading their own backup; statements are still pre-checked so an
// unsupported statement (ATTACH, VACUUM, ...) fails before anything runs
// instead of leaving a half-restored database.
export async function backupRestore(db, request) {
  const text = await readUploadText(request);
  const statements = splitSql(text);

  const createWords = statements.find((s) =>
    /^CREATE\s+TABLE\s+(IF\s+NOT\s+EXISTS\s+)?["'`[]?words["'`\]]?[\s(]/i.test(s));
  const hasInsert = statements.some((s) => /^INSERT\b/i.test(s));
  if (!statements.some((s) => /^CREATE\s+TABLE\b/i.test(s)) || !hasInsert) {
    abort(400, "这不是有效的 SQL 备份文件（备份需为 .sql）");
  }
  if (!createWords) {
    abort(400, "备份文件里没有 words 词库表，可能不是本系统的备份");
  }
  if (!/\bword\b/i.test(createWords) || !/\bmeaning\b/i.test(createWords)) {
    abort(400, "备份文件的 words 表结构不完整");
  }
  if (!statements.some((s) =>
    /^INSERT\s+(OR\s+\w+\s+)?INTO\s+["'`[]?words["'`\]]?[\s(]/i.test(s))) {
    abort(400, "备份文件里没有单词数据");
  }

  const runnable = [];
  for (const stmt of statements) {
    const head = (stmt.match(/^[A-Za-z]+/) || [""])[0].toUpperCase();
    // D1 batch is already atomic and PRAGMA foreign_keys is a no-op there;
    // our dump's table order is FK-safe without them.
    if (head === "BEGIN" || head === "COMMIT" || head === "END" ||
        /^PRAGMA\s+foreign_keys\b/i.test(stmt)) continue;
    if (!["CREATE", "DROP", "INSERT", "REPLACE", "UPDATE", "DELETE",
      "ALTER", "PRAGMA"].includes(head)) {
      abort(400, `备份文件包含不支持的语句（${head || "未知"}），已取消恢复`);
    }
    runnable.push(stmt);
  }

  // Flask version saved a before-restore snapshot file first. D1 has no
  // filesystem to keep it in, so the snapshot is generated (which also
  // proves the current database is readable before anything is dropped)
  // and then discarded; the response note tells the user to export first.
  await buildBackupSql(db);

  let done = 0;
  try {
    for (let i = 0; i < runnable.length; i += 100) {
      const chunk = runnable.slice(i, i + 100);
      if (typeof db.batch === "function") {
        await db.batch(chunk.map((s) => db.prepare(s)));
      } else {
        for (const s of chunk) await db.prepare(s).run();
      }
      done += chunk.length;
    }
  } catch (e) {
    abort(400, `恢复失败（已执行 ${done}/${runnable.length} 条语句，` +
      `数据库可能处于中间状态，请重新上传备份恢复）：${e.message || e}`);
  }

  let words = 0;
  try {
    words = (await first(db, "SELECT COUNT(*) AS c FROM words")).c;
  } catch {
    abort(400, "恢复后读不到 words 词库表，请重新上传备份恢复");
  }
  return {
    ok: true,
    words,
    snapshot: "d1-no-file-snapshot",
    note: "云端版没有本地文件系统，恢复前无法自动保存快照文件；" +
      "下次恢复前请先点「导出备份」下载当前数据的 .sql 留存。",
  };
}
