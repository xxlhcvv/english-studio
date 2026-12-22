-- English Learning Studio / 英语学习工作台 数据库结构
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    username    TEXT NOT NULL UNIQUE,
    created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS textbooks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    stage       TEXT NOT NULL,              -- 小学 / 初中 / 高中
    book_name   TEXT NOT NULL,              -- 三年级上册 / 九年级全一册
    grade       INTEGER NOT NULL,           -- 3..9
    term        TEXT NOT NULL,              -- 上 / 下 / 全
    sort_order  INTEGER NOT NULL,
    UNIQUE (stage, book_name)
);

CREATE TABLE IF NOT EXISTS units (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    textbook_id INTEGER NOT NULL REFERENCES textbooks(id) ON DELETE CASCADE,
    unit_no     INTEGER NOT NULL,
    title       TEXT NOT NULL,
    sort_order  INTEGER NOT NULL,
    UNIQUE (textbook_id, unit_no)
);

CREATE TABLE IF NOT EXISTS words (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    word        TEXT NOT NULL,
    ipa         TEXT NOT NULL DEFAULT '',
    pos         TEXT NOT NULL DEFAULT '',
    meaning     TEXT NOT NULL DEFAULT '',
    unit_id     INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    page        INTEGER,
    UNIQUE (word, unit_id)
);
CREATE INDEX IF NOT EXISTS idx_words_unit ON words(unit_id);
CREATE INDEX IF NOT EXISTS idx_words_word ON words(word);
CREATE INDEX IF NOT EXISTS idx_words_word_lower ON words(lower(word));

CREATE TABLE IF NOT EXISTS word_meanings (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    word_id     INTEGER NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    cn          TEXT NOT NULL,
    sort_order  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_meanings_word ON word_meanings(word_id);

CREATE TABLE IF NOT EXISTS phrases (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    word_id     INTEGER NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    en          TEXT NOT NULL,
    cn          TEXT NOT NULL,
    sort_order  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_phrases_word ON phrases(word_id);

CREATE TABLE IF NOT EXISTS grammar_points (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    unit_id     INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    content     TEXT NOT NULL,
    sort_order  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_grammar_unit ON grammar_points(unit_id);

CREATE TABLE IF NOT EXISTS examples (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    word_id     INTEGER NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    en          TEXT NOT NULL,
    cn          TEXT NOT NULL DEFAULT '',
    is_ai       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_examples_word ON examples(word_id);

CREATE TABLE IF NOT EXISTS user_word_progress (
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    word_id     INTEGER NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    status      TEXT NOT NULL DEFAULT 'learning',   -- learning / mastered / fuzzy
    familiarity INTEGER NOT NULL DEFAULT 0,         -- 0..10
    ease        REAL NOT NULL DEFAULT 2.5,          -- SM-2 难度系数，随表现累积
    study_count INTEGER NOT NULL DEFAULT 0,
    last_seen   TEXT,
    next_review TEXT,
    updated_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    PRIMARY KEY (user_id, word_id)
);
CREATE INDEX IF NOT EXISTS idx_progress_status ON user_word_progress(user_id, status);
CREATE INDEX IF NOT EXISTS idx_progress_review ON user_word_progress(user_id, next_review);

CREATE TABLE IF NOT EXISTS review_records (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    word_id     INTEGER NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    grade       TEXT NOT NULL,              -- forgot / fuzzy / good / easy
    interval_days INTEGER NOT NULL DEFAULT 0,
    next_review TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_review_user ON review_records(user_id, created_at);

CREATE TABLE IF NOT EXISTS test_sessions (
    id          TEXT PRIMARY KEY,               -- 出题时生成的试卷号，提交时校验
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    total       INTEGER NOT NULL,
    payload     TEXT NOT NULL,                  -- JSON: [{qid, word_id, type, options}]
    submitted   INTEGER NOT NULL DEFAULT 0,     -- 1 = 已交卷，重复提交直接拒绝
    correct     INTEGER,
    duration_sec INTEGER,
    created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_test_session_user ON test_sessions(user_id, created_at);

CREATE TABLE IF NOT EXISTS test_records (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    mode        TEXT NOT NULL,
    total       INTEGER NOT NULL,
    correct     INTEGER NOT NULL,
    duration_sec INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS wrong_words (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    word_id     INTEGER NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    wrong_answer TEXT,
    wrong_count INTEGER NOT NULL DEFAULT 1,
    last_wrong_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    resolved    INTEGER NOT NULL DEFAULT 0,
    resolved_at TEXT,
    source      TEXT NOT NULL DEFAULT 'review',  -- review / test
    UNIQUE (user_id, word_id)
);
CREATE INDEX IF NOT EXISTS idx_wrong_user ON wrong_words(user_id, resolved);

CREATE TABLE IF NOT EXISTS favorites (
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    word_id     INTEGER NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    PRIMARY KEY (user_id, word_id)
);

CREATE TABLE IF NOT EXISTS daily_goals (
    user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    new_target  INTEGER NOT NULL DEFAULT 20,
    review_target INTEGER NOT NULL DEFAULT 30,
    updated_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS app_settings (
    user_id          INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    tts_rate         REAL NOT NULL DEFAULT 0.88,
    tts_accent       TEXT NOT NULL DEFAULT 'en-GB',
    reminder_enabled INTEGER NOT NULL DEFAULT 1,
    reduce_motion    INTEGER NOT NULL DEFAULT 0,
    updated_at       TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS study_sessions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day         TEXT NOT NULL,           -- YYYY-MM-DD
    words_studied INTEGER NOT NULL DEFAULT 0,
    duration_sec INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_day ON study_sessions(user_id, day);

CREATE TABLE IF NOT EXISTS phonetics (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol      TEXT NOT NULL UNIQUE,
    category    TEXT NOT NULL,           -- 元音 / 辅音
    sub_category TEXT NOT NULL,          -- 单元音 / 双元音 / 爆破音 ...
    example_word TEXT NOT NULL,
    example_ipa  TEXT NOT NULL,
    example_cn   TEXT NOT NULL,
    tip         TEXT DEFAULT ''
);
