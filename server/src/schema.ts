import { integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const jobs = sqliteTable("jobs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  dedupeKey: text("dedupe_key").notNull().unique(),
  company: text("company").notNull(),
  title: text("title").notNull(),
  city: text("city").notNull(),
  salaryText: text("salary_text").notNull(),
  salaryMinK: real("salary_min_k"),
  salaryMaxK: real("salary_max_k"),
  // Which channel the displayed salary came from (e.g. 猎聘 / 示例公司官网); null when undisclosed.
  salarySource: text("salary_source"),
  experience: text("experience").notNull().default("未标注"),
  education: text("education").notNull().default("未标注"),
  // Primary channel label + link: the official site when one exists, else the platform.
  platform: text("platform").notNull(),
  url: text("url").notNull(),
  tags: text("tags").notNull().default("[]"),
  matchPoints: text("match_points").notNull().default("[]"),
  gapPoints: text("gap_points").notNull().default("[]"),
  outsourcingNote: text("outsourcing_note"),
  publishedDate: text("published_date"),
  status: text("status", { enum: ["pending", "want", "applied", "no"] })
    .notNull()
    .default("pending"),
  firstSeenAt: integer("first_seen_at", { mode: "timestamp_ms" }).notNull(),
  lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }).notNull(),
});

// Every channel a job was seen on. One job row can have an official source
// plus several platform sources; that is how cross-channel duplicates merge
// into a single card instead of repeating.
export const jobSources = sqliteTable(
  "job_sources",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    jobId: integer("job_id").notNull(),
    channelType: text("channel_type", { enum: ["official", "platform"] }).notNull(),
    channelName: text("channel_name").notNull(),
    companyKey: text("company_key"),
    url: text("url").notNull(),
    salaryText: text("salary_text"),
    salaryMinK: real("salary_min_k"),
    salaryMaxK: real("salary_max_k"),
    firstSeenAt: integer("first_seen_at", { mode: "timestamp_ms" }).notNull(),
    lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [uniqueIndex("job_sources_job_url").on(t.jobId, t.url)],
);

// Verified company career-page list. lastCheckedAt only moves when a refresh
// actually opened that company's site. The 21 companies split into rotation
// groups A/B/C (7 each, Shanghai + big-tech mixed); each refresh checks one
// group only, so a full cycle takes three refreshes.
export const companySources = sqliteTable("company_sources", {
  key: text("key").primaryKey(),
  company: text("company").notNull(),
  careersUrl: text("careers_url").notNull(),
  grp: text("grp", { enum: ["shanghai", "bigtech"] }).notNull(),
  tier: text("tier", { enum: ["core", "rotation"] }).notNull(),
  rotationGroup: text("rotation_group", { enum: ["A", "B", "C"] })
    .notNull()
    .default("A"),
  note: text("note").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  lastCheckedAt: integer("last_checked_at", { mode: "timestamp_ms" }),
});

// Persisted rotation cursor (single row, id=1). pendingGroup is the group a
// started refresh is checking; it only advances to nextGroup when that
// refresh actually saves, so a failed refresh retries the same group.
export const rotationState = sqliteTable("rotation_state", {
  id: integer("id").primaryKey(),
  nextGroup: text("next_group", { enum: ["A", "B", "C"] }),
  pendingGroup: text("pending_group", { enum: ["A", "B", "C"] }),
  lastCompletedGroup: text("last_completed_group", { enum: ["A", "B", "C"] }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }),
});

export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  cities: text("cities").notNull().default(""),
  salaryFloorK: real("salary_floor_k").notNull().default(20),
  experience: text("experience").notNull().default(""),
  excludeOutsourcing: integer("exclude_outsourcing", { mode: "boolean" })
    .notNull()
    .default(true),
  education: text("education").notNull().default(""),
});

export const skillProgress = sqliteTable("skill_progress", {
  skillKey: text("skill_key").primaryKey(),
  checked: integer("checked", { mode: "boolean" }).notNull().default(true),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
