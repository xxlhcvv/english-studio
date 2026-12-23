# 英语学习工作台 · Cloudflare 版

Flask 版（`../english-studio`）完整移植（两轮）：Cloudflare Pages 静态前端 +
Pages Functions API + D1 数据库。目标域名 `xxhhcvv.ccwu.cc`，电脑关机也能在手机打开。

## 已移植

- 登录保护：单用户密码（环境变量 `APP_PASSWORD`，可选 `APP_USER`），
  HMAC 签名 cookie 会话（1 年），页面和 `/api/*` 都要登录（`/api/login` 除外）
- 演示模式：登录页「演示体验」免登录只读浏览单词/语法/音标/规则，
  服务端白名单放行只读接口，其余接口与所有写请求返回 403，
  返回数据抹除个人学习字段（掌握状态、收藏、复习进度等）
- 今日一句：34 句英文名句带中文释义与作者，按日期轮换，
  首页与单词页顶部卡片展示，带语音朗读
- 首页 dashboard：`GET /api/overview`
- 智能背词/复习：`GET /api/review/queue|overview|leech`，评分 `POST /api/progress`
  （SRS 调度与 `services/srs.py` + `services/progress.py` 一致：SM-2 变体、
  熟悉度累计、错词同步、学习会话计数）
- 单词学习：`GET /api/library`、`/api/books/:id/units`、`/api/units/:id`、
  `/api/words`、`/api/words/:id`、`/api/search`（详情里的
  `sentence_examples`/`similar` 暂为空数组）
- 测试：`GET /api/test/options`、`POST /api/test/generate|submit`
  （六种题型、服务端判分、试卷号幂等、错题入库，与 Flask 版一致）
- 错题本：`GET /api/wrong`、`/api/wrong/summary`、`/api/wrong/confusions`、
  `POST /api/wrong/:id/resolve`
- 收藏：`GET /api/favorites`、`POST /api/favorites/toggle`
- 统计：`GET /api/stats/summary`、`/api/stats/report`
- 设置/目标/心跳：`GET|POST /api/settings`、`/api/goals`、`POST /api/sessions/heartbeat`
  （`db_size` 在 D1 下固定返回 0）
- 标记状态：`POST /api/progress/mark`

- 语法课堂：`GET /api/grammar/overview`、`/api/grammar`（解析结构公式/例句/易错点、
  续行合并）、配套练习 `GET /api/grammar/quiz` + `POST /api/grammar/quiz/submit`
  （填空/选正确形式/改错，出题逻辑与原版一致）
- 音标训练：`GET /api/phonetics`、`/api/phonetics/quiz`、`POST /api/phonetics/record`
- AI 老师：`POST /api/ai/ask` 改为调 **Gemini API**（见下方环境变量），
  输入限 200 字、输出限 800 tokens、登录后才可调；
  情景对话 `GET /api/ai/dialogues[/:id]`、`POST /api/ai/dialogue/record` 与
  学习建议 `GET /api/ai/advice` 为本地逻辑移植（与原版一致）
- 导出：`GET /api/export/words|wrong|favorites.csv` 与 `.anki.txt`（BOM/格式与原版一致）、
  打印页数据 `GET /api/export/print`（页面 `/export/print` 为静态页调此接口）
- 定级测评：`GET /api/placement/questions`、`POST /api/placement/submit`
  （分层抽词、词汇量估算、推荐起始册，与原版一致）
- 发音规则：`GET /api/rules`、`/api/rules/summary`（静态数据打包进 Functions）
- 备份（D1 等价替代）：`GET /api/backup/export` 下载全量 **SQL** 备份、
  `POST /api/backup/restore` 上传 .sql 恢复（覆盖全库，20MB 上限）、
  `GET /api/backup/list` 返回兼容字段并说明无本地备份目录。
  原版 .db 文件备份/自动备份/恢复前快照依赖本地文件系统，云端无法等价：
  恢复前请先下载一份当前备份。设置页文案已同步修改。

## 未移植 / 差异

- 无 501 占位接口。单词详情 `sentence_examples`/`similar` 仍为空数组。
- AI 答疑不再是纯本地规则：无 `GEMINI_API_KEY` 时 `/api/ai/ask` 返回 503 明确提示，
  其余 AI 功能（对话/建议）不受影响。

## 目录

```
public/                 静态前端（templates 渲染结果 + static 资源）
functions/_middleware.js  页面登录保护
functions/api/[[path]].js /api/* 路由 + 登录
functions/_lib/         util、srs、handlers、test、grammar、phonetics、ai、
                       export、placement、rules、backup、data-rules、data-dialogues
migrations/0001_schema.sql  D1 表结构（与源 schema.sql 相同）
scripts/build-frontend.py   templates -> public/*.html（需 jinja2）
scripts/export-db.py        studio.db -> D1 导入 SQL
tests/run-tests.mjs         本地全流程测试（node:sqlite 模拟 D1）
wrangler.toml
```

## 本地运行

```bash
npm install
python3 scripts/export-db.py ../english-studio/db/studio.db import.sql
npx wrangler d1 execute english-studio --local --file=import.sql
npx wrangler pages dev public --binding APP_PASSWORD=你的密码
# 打开 http://localhost:8788 ，用该密码登录（账号任意，除非设了 APP_USER）
node tests/run-tests.mjs   # 76 项接口测试（含 AI mock，不真调外部 API）
```

注意：`wrangler.toml` 里的 `database_id` 是本地占位 UUID，让本地 dev 与
`d1 execute --local` 共用同一个本地库；部署前必须换成真实 ID（见下）。

前端改动后重新生成：`python3 scripts/build-frontend.py`
（用源项目 venv 的 python，或先 `pip install jinja2`）。

## 部署到 Cloudflare（需要账号操作，本轮未执行）

1. 登录：`npx wrangler login`
2. 建 D1：`npx wrangler d1 create english-studio`
   把输出的 `database_id` 填回 `wrangler.toml`（替换占位 UUID）。
3. 用**最新**的 studio.db 生成导入 SQL 并导入远程 D1：
   ```bash
   python3 scripts/export-db.py <最新studio.db路径> import.sql
   npx wrangler d1 execute english-studio --remote --file=import.sql
   ```
   导入 SQL 含建表（IF NOT EXISTS）+ 全部数据（INSERT OR REPLACE），
   可对任意 studio.db 生成，不要用旧副本的数据上线。
4. 建 Pages 项目并部署：
   ```bash
   npx wrangler pages project create english-studio --production-branch main
   npx wrangler pages deploy public --project-name english-studio
   ```
   （`functions/` 会随部署一起上传；D1 绑定来自 wrangler.toml。
   若控制台里绑定没生效：Pages 项目 → Settings → Bindings →
   添加 D1，变量名 `DB`，选刚建的库，然后重新部署。）
5. 设置密码（不要写进代码/仓库）：
   ```bash
   npx wrangler pages secret put APP_PASSWORD --project-name english-studio
   # 可选：npx wrangler pages secret put APP_USER --project-name english-studio
   # AI 老师（可选，不设则 /api/ai/ask 返回 503，其余功能正常）：
   npx wrangler pages secret put GEMINI_API_KEY --project-name english-studio
   # 可选模型名（默认 gemini-3.5-flash-lite）：
   npx wrangler pages secret put GEMINI_MODEL --project-name english-studio
   ```
   设置后重新部署一次使变量生效。
6. 绑域名：Pages 项目 → Custom domains → 添加 `xxhhcvv.ccwu.cc`
   （该域名需先托管到同一 Cloudflare 账号；按提示在 DNSHE 改 NS 或加 CNAME，
   直接激活、不要手动加别名记录，与之前 edgetunnel 绑域名的做法一致）。
7. 打开 `https://xxhhcvv.ccwu.cc`，用 APP_PASSWORD 登录验证：
   首页数据、背词评分、测试提交各试一次。

## 已知差异 / 风险

- 日期按 Asia/Shanghai 计算（源版用电脑本地时间），一致。
- 登录失败限流只有 0.8 秒延迟（源版进程内计数在 Workers 上不成立）；
  密码请设强一点。会话 cookie 为 Secure+HttpOnly，本地 http 调试时
  浏览器可能不保存 Secure cookie——wrangler dev 下 Chrome 对 localhost 例外。
- 单用户固定 `user_id=1`，与源版一致。
- 免费域名是平台二级域名，可能被回收；数据在 D1，换域名重新绑即可。
- D1 免费额度（每天读 500 万行/写 10 万行量级）对单人使用绰绰有余。
