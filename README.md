# Job Board

从多个招聘平台汇总职位，去重后集中查看、筛选和标记投递状态。

## 依赖

- [Bun](https://bun.sh) ≥ 1.1

## 启动

```bash
bun install
bun run build        # 构建前端
bun run dev          # 启动服务，默认 http://localhost:3000
```

`PORT` 环境变量可改端口：

```bash
PORT=8080 bun run dev
```

数据库文件默认写在当前目录的 `data.db`，可用 `DB_PATH` 指定路径：

```bash
DB_PATH=/var/data/jobs.db bun run dev
```

## 导入职位数据

`sample-data.json` 是数据格式示例，包含三条示例职位。

用 curl 导入（服务运行时）：

```bash
curl -X POST http://localhost:3000/api/jobs/import \
  -H "content-type: application/json" \
  -d "{\"jobs\": $(cat sample-data.json)}"
```

也可以替换 `sample-data.json` 的内容，按同样格式准备自己的数据再导入。

每次导入会自动去重（同公司 + 城市 + 相似职位名视为同一条，合并渠道来源），已标记状态的职位不会被覆盖。

## 手动新增单条职位

```bash
curl -X POST http://localhost:3000/api/jobs \
  -H "content-type: application/json" \
  -d '{
    "company": "公司名",
    "title": "职位名",
    "city": "城市",
    "salaryText": "20-30K/月",
    "salaryMinK": 20,
    "salaryMaxK": 30,
    "experience": "3年以上",
    "education": "本科",
    "platform": "BOSS直聘",
    "url": "https://...",
    "tags": ["Java", "Python", "SQL"],
    "matchPoints": ["Java 后端经验对口"],
    "gapPoints": []
  }'
```

## API

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/board` | 获取全部数据 |
| POST | `/api/jobs/import` | 批量导入 `{"jobs": [...]}` |
| POST | `/api/jobs` | 新增单条职位 |
| POST | `/api/jobs/status` | 更新状态 `{"id": 1, "status": "want"}` |
| POST | `/api/jobs/status/bulk` | 批量更新 `{"ids": [1,2], "status": "applied"}` |
| POST | `/api/settings` | 保存筛选条件 |
| POST | `/api/skills/toggle` | 勾选技术栈清单 `{"key": "spark-hive", "checked": true}` |

职位状态枚举：`pending`（待看）、`want`（想投）、`applied`（已投）、`no`（不合适）。

## 目录结构

```
client/   前端（React + TypeScript + Tailwind）
server/   服务端（Bun HTTP + bun:sqlite + Drizzle ORM）
sample-data.json   数据格式示例
```

## License

MIT
