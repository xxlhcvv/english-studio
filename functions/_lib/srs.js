// SRS scheduling + review recording, ported 1:1 from services/srs.py,
// services/progress.py and services/sessions.py.
import { all, first, run, todayStr, addDays, NOW_SQL, USER_ID } from "./util.js";

const GRADES = {
  forgot: { ease: -0.30, min: 0 },
  fuzzy: { ease: -0.10, min: 1 },
  good: { ease: 0.05, min: 2 },
  easy: { ease: 0.15, min: 4 },
};
const FIRST_INTERVAL = { forgot: 0, fuzzy: 1, good: 3, easy: 5 };
const MAX_INTERVAL = 365;
const STATUS_MAP = { forgot: "learning", fuzzy: "fuzzy", good: "mastered", easy: "mastered" };
const FAMILIARITY = { forgot: 0, fuzzy: 1, good: 3, easy: 4 };

export function schedule(grade, lastInterval = 0, ease = 2.5) {
  const cfg = GRADES[grade];
  if (!cfg) throw new Error("未知记忆等级: " + grade);
  ease = Math.max(1.3, Math.min(3.0, ease + cfg.ease));
  let interval;
  if (grade === "forgot") interval = 0;
  else if (!lastInterval || lastInterval <= 0) interval = FIRST_INTERVAL[grade];
  else if (grade === "fuzzy")
    interval = Math.min(30, Math.max(cfg.min, Math.round(lastInterval * 0.6)));
  else
    interval = Math.min(MAX_INTERVAL,
      Math.max(lastInterval + 1, Math.round(lastInterval * ease)));
  return {
    interval_days: interval,
    ease: Math.round(ease * 100) / 100,
    next_review: addDays(todayStr(), Math.max(interval, 0)),
    status: STATUS_MAP[grade],
    familiarity: FAMILIARITY[grade],
  };
}

const FAM_DELTA = { forgot: -2, fuzzy: 1, good: 3, easy: 4 };
const MASTERED_FAM = 6;
const FAM_MAX = 10;

function statusFor(grade, fam) {
  if (grade === "forgot") return "learning";
  if (grade === "fuzzy") return "fuzzy";
  return fam >= MASTERED_FAM ? "mastered" : "learning";
}

export async function touchSession(db, words = 0, duration = 0) {
  const today = todayStr();
  const row = await first(db,
    "SELECT id FROM study_sessions WHERE user_id = ? AND day = ?", USER_ID, today);
  if (row) {
    await run(db, `UPDATE study_sessions SET words_studied = words_studied + ?,
                   duration_sec = duration_sec + ? WHERE id = ?`, words, duration, row.id);
  } else {
    await run(db, `INSERT INTO study_sessions(user_id, day, words_studied, duration_sec)
                   VALUES (?,?,?,?)`, USER_ID, today, words, duration);
  }
}

export async function recordReview(db, wordId, grade, countWords = true) {
  const last = await first(db, `SELECT interval_days FROM review_records
    WHERE user_id = ? AND word_id = ? ORDER BY id DESC LIMIT 1`, USER_ID, wordId);
  const prev = await first(db, `SELECT familiarity, ease FROM user_word_progress
    WHERE user_id = ? AND word_id = ?`, USER_ID, wordId);
  const prevFam = prev?.familiarity || 0;
  const ease0 = prev?.ease || 2.5;
  const plan = schedule(grade, last?.interval_days || 0, ease0);
  const fam = Math.max(0, Math.min(FAM_MAX, prevFam + FAM_DELTA[grade]));
  const status = statusFor(grade, fam);

  const stmts = [
    db.prepare(`INSERT INTO user_word_progress
      (user_id, word_id, status, familiarity, ease, study_count, last_seen, next_review, updated_at)
      VALUES (?,?,?,?,?,1,${NOW_SQL},?,${NOW_SQL})
      ON CONFLICT(user_id, word_id) DO UPDATE SET
        status = excluded.status, familiarity = excluded.familiarity, ease = excluded.ease,
        study_count = study_count + 1, last_seen = excluded.last_seen,
        next_review = excluded.next_review, updated_at = excluded.updated_at`)
      .bind(USER_ID, wordId, status, fam, plan.ease, plan.next_review),
    db.prepare(`INSERT INTO review_records(user_id, word_id, grade, interval_days, next_review)
      VALUES (?,?,?,?,?)`).bind(USER_ID, wordId, grade, plan.interval_days, plan.next_review),
  ];
  if (grade === "forgot" || grade === "fuzzy") {
    stmts.push(db.prepare(`INSERT INTO wrong_words
      (user_id, word_id, wrong_count, last_wrong_at, source, resolved, resolved_at)
      VALUES (?,?,1,${NOW_SQL},'review',0,NULL)
      ON CONFLICT(user_id, word_id) DO UPDATE SET
        wrong_count = wrong_count + 1, last_wrong_at = ${NOW_SQL},
        source = 'review', resolved = 0, resolved_at = NULL`).bind(USER_ID, wordId));
  }
  await db.batch(stmts);
  if (countWords) await touchSession(db, 1, 0);
  plan.familiarity = fam;
  plan.status = status;
  return plan;
}

export async function recordTestCorrect(db, wordId) {
  const prev = await first(db, `SELECT familiarity, status, next_review
    FROM user_word_progress WHERE user_id = ? AND word_id = ?`, USER_ID, wordId);
  const fam = Math.min(FAM_MAX, (prev?.familiarity || 0) + 1);
  let status;
  if (fam >= MASTERED_FAM) status = "mastered";
  else {
    status = prev?.status || "learning";
    if (status === "mastered") status = "learning";
  }
  const nextReview = prev?.next_review || addDays(todayStr(), 1);
  await run(db, `INSERT INTO user_word_progress
    (user_id, word_id, status, familiarity, ease, study_count, last_seen, next_review, updated_at)
    VALUES (?,?,?,?,2.5,0,${NOW_SQL},?,${NOW_SQL})
    ON CONFLICT(user_id, word_id) DO UPDATE SET
      status = excluded.status, familiarity = excluded.familiarity,
      last_seen = excluded.last_seen,
      next_review = COALESCE(user_word_progress.next_review, excluded.next_review),
      updated_at = excluded.updated_at`, USER_ID, wordId, status, fam, nextReview);
}

export { all, first, run };
