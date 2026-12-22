# English Studio（英语学习工作台）

单用户英语学习 Web 应用，部署在 Cloudflare Pages + Functions + D1，手机电脑随时打开，本地关机不影响使用。

## 功能

- 单词学习：按教材/单元导航，音标、词性、释义、短语、出处，发音、收藏、标记掌握，中英文搜索
- 智能背词：SM-2 间隔重复，四档掌握程度影响下次复习时间
- 单词测试：英译中、中译英、拼写、选择、听音辨词、纯听写六种题型，答错自动进错题本
- 语法课堂（765 个语法点 + 测验）、音标训练（48 个音标 + 测验）、定级测试
- AI 英语老师：接入 Gemini API，单词/语法答疑、翻译纠错、情景对话、学习建议
- 错题本、收藏、学习统计、每日计划、数据导出（CSV/Anki）与备份恢复
- 登录保护（密码以平台加密变量管理）、深色模式、移动端适配

## 技术栈

Cloudflare Pages（前端）+ Pages Functions（后端 API）+ D1 / SQLite（数据库，18 张表）+ Gemini API

## 部署

1. `npx wrangler d1 create english-studio`，把返回的 database_id 填入 `wrangler.toml`
2. `npx wrangler d1 execute english-studio --remote --file=migrations/0001_schema.sql` 建表并导入自己的词库数据
3. `npx wrangler pages deploy public --project-name=english-studio`
4. 在 Pages 项目设置加密变量：`APP_PASSWORD`（必填，登录密码）、`GEMINI_API_KEY`（可选，AI 老师）、`APP_USER`（可选，固定账号）

## 测试

`node tests/run-tests.mjs`（76 个测试，覆盖核心接口与登录鉴权）

## 说明

- 仓库不含个人学习数据与词库导入文件，部署后需自行导入数据
- 音标音频文件未随仓库分发，放入 `public/static/audio/ipa/` 即可启用真人发音，缺失时自动退回浏览器 TTS
