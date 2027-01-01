import { asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "./db";
import * as schema from "./schema";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const SKILLS: { key: string; label: string; detail: string; keywords: string[] }[] = [
  { key: "java", label: "Java", detail: "Java 开发", keywords: ["Java"] },
  { key: "python", label: "Python", detail: "Python 开发", keywords: ["Python"] },
  { key: "sql", label: "SQL", detail: "数据查询与分析", keywords: ["SQL"] },
  { key: "data-analysis", label: "数据分析", detail: "数据分析与可视化", keywords: ["数据分析", "数据挖掘"] },
  { key: "backend", label: "后端开发", detail: "服务端架构与开发", keywords: ["后端", "服务端", "微服务"] },
  { key: "frontend", label: "前端开发", detail: "Web 前端开发", keywords: ["前端", "React", "Vue"] },
  { key: "product", label: "产品设计", detail: "产品规划与需求分析", keywords: ["产品", "需求", "原型"] },
  { key: "ml", label: "机器学习", detail: "模型训练与评估", keywords: ["机器学习", "深度学习", "模型"] },
];

const DEFAULT_SETTINGS = {
  cities: "",
  salaryFloorK: 20,
  experience: "",
  excludeOutsourcing: true,
  education: "",
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function parseArr(s: string): string[] {
  try {
    const v: unknown = JSON.parse(s);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function shanghaiDate(d: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

// COMPANY_ALIASES can be populated via a config file or environment variable for site-specific
// normalization. By default the alias table is empty; deduplication relies on name normalization.
const COMPANY_ALIASES: Record<string, string> = {};

function canonicalCompany(name: string) {
  let s = name.toLowerCase().replace(/[\s·・\-_/\\()（）[\]]/g, "");
  s = s.replace(/(有限责任公司|股份有限公司|有限公司|集团|公司)$/g, "");
  return COMPANY_ALIASES[s] ?? s;
}

function companyMatches(a: string, b: string) {
  const ca = canonicalCompany(a);
  const cb = canonicalCompany(b);
  if (ca === cb) return true;
  const [short, long] = ca.length <= cb.length ? [ca, cb] : [cb, ca];
  return short.length >= 3 && long.includes(short);
}

function citySet(city: string) {
  return new Set(
    city
      .split(/[/、,，;；\s]+/)
      .map((c) => c.trim().replace(/市$/, ""))
      .filter(Boolean),
  );
}

function displayCity(city: string) {
  const set = citySet(city);
  const preferred = DEFAULT_SETTINGS.cities
    .split(/[/、,，;；\s]+/)
    .map((c) => c.trim().replace(/市$/, ""))
    .filter(Boolean);
  for (const p of preferred) {
    if (set.has(p)) return p;
  }
  return [...set][0] ?? city.trim();
}

function parseTitle(title: string) {
  const bracket = title.match(/[（(【\[]([^）)】\]]+)[）)】\]]/);
  const direction = (bracket?.[1] ?? "").replace(/方向$/, "").trim().toLowerCase();
  let core = title.replace(/[（(【\[][^）)】\]]*[）)】\]]/g, "");
  core = core
    .toLowerCase()
    .replace(/[\s·・\-_/\\,，:：]/g, "")
    .replace(/^(高级|资深|专家|初级|中级|lead|senior|staff|principal)+/g, "");
  return { core, direction };
}

function titleMatches(a: string, b: string) {
  const ta = parseTitle(a);
  const tb = parseTitle(b);
  if (ta.direction && tb.direction && ta.direction !== tb.direction) {
    if (!ta.direction.includes(tb.direction) && !tb.direction.includes(ta.direction)) return false;
  }
  if (ta.core === tb.core) return true;
  const [short, long] = ta.core.length <= tb.core.length ? [ta.core, tb.core] : [tb.core, ta.core];
  return short.length >= 5 && long.includes(short) && short.length / long.length >= 0.6;
}

function parseSalaryRange(text: string | null) {
  if (!text || text === "未披露") return { min: null, max: null };
  const nums = [...text.matchAll(/(\d+(?:\.\d+)?)\s*[kK万]/g)].map((m) => {
    const v = Number(m[1]);
    return text.includes("万") && !/[kK]/.test(m[0]) ? v * 10 : v;
  });
  if (nums.length === 0) return { min: null, max: null };
  return { min: Math.min(...nums), max: Math.max(...nums) };
}

function unionCap(a: string[], b: string[], cap: number) {
  return [...new Set([...a, ...b])].slice(0, cap);
}

type NormSource = {
  channelType: "official" | "platform";
  channelName: string;
  companyKey: string | null;
  url: string;
  salaryText: string | null;
  salaryMinK: number | null;
  salaryMaxK: number | null;
};

function pickPrimaryAndSalary(sources: NormSource[], fallback: { platform: string; url: string }) {
  const official = sources.find((s) => s.channelType === "official");
  const primary = official ?? sources[0];
  const disclosed = sources.filter((s) => s.salaryText && s.salaryText !== "未披露");
  const salaryFrom = disclosed.find((s) => s.channelType === "official") ?? disclosed[0];
  return {
    platform: primary?.channelName ?? fallback.platform,
    url: primary?.url ?? fallback.url,
    salaryText: salaryFrom?.salaryText ?? "未披露",
    salaryMinK: salaryFrom?.salaryMinK ?? null,
    salaryMaxK: salaryFrom?.salaryMaxK ?? null,
    salarySource: salaryFrom?.channelName ?? null,
  };
}

// ---------------------------------------------------------------------------
// Types from JSON input
// ---------------------------------------------------------------------------

export type SourceInput = {
  channelType: "official" | "platform";
  channelName: string;
  companyKey?: string | null;
  url: string;
  salaryText?: string | null;
  salaryMinK?: number | null;
  salaryMaxK?: number | null;
};

export type JobInput = {
  company: string;
  title: string;
  city: string;
  salaryText: string;
  salaryMinK?: number | null;
  salaryMaxK?: number | null;
  experience?: string;
  education?: string;
  platform: string;
  url: string;
  tags?: string[];
  matchPoints?: string[];
  gapPoints?: string[];
  outsourcingNote?: string | null;
  publishedDate?: string | null;
  sources?: SourceInput[];
};

function normalizeSources(j: JobInput): NormSource[] {
  const list: NormSource[] = [];
  const push = (s: SourceInput) => {
    if (!/^https?:\/\//.test(s.url)) return;
    if (list.some((x) => x.url === s.url)) return;
    const range =
      s.salaryMinK != null || s.salaryMaxK != null
        ? { min: s.salaryMinK ?? null, max: s.salaryMaxK ?? null }
        : parseSalaryRange(s.salaryText ?? null);
    list.push({
      channelType: s.channelType,
      channelName: s.channelName,
      companyKey: s.companyKey ?? null,
      url: s.url,
      salaryText: s.salaryText ?? null,
      salaryMinK: range.min,
      salaryMaxK: range.max,
    });
  };
  for (const s of j.sources ?? []) push(s);
  if (!list.some((x) => x.url === j.url)) {
    const isOfficial = j.platform.includes("官网");
    push({
      channelType: isOfficial ? "official" : "platform",
      channelName: j.platform,
      companyKey: null,
      url: j.url,
      salaryText: j.salaryText,
      salaryMinK: j.salaryMinK ?? null,
      salaryMaxK: j.salaryMaxK ?? null,
    });
  }
  return list;
}

type JobRow = typeof schema.jobs.$inferSelect;
type SourceRow = typeof schema.jobSources.$inferSelect;

// ---------------------------------------------------------------------------
// Upsert logic
// ---------------------------------------------------------------------------

export async function upsertJobs(incoming: JobInput[], seenAt: Date) {
  const jobRows: JobRow[] = await db.select().from(schema.jobs);
  const sourceRows: SourceRow[] = await db.select().from(schema.jobSources);
  const sourcesByJob = new Map<number, SourceRow[]>();
  for (const s of sourceRows) {
    const arr = sourcesByJob.get(s.jobId) ?? [];
    arr.push(s);
    sourcesByJob.set(s.jobId, arr);
  }

  let added = 0;
  let updated = 0;

  for (const j of incoming) {
    const inSources = normalizeSources(j);
    if (inSources.length === 0) continue;
    const city = displayCity(j.city);

    let existing = jobRows.find((r) =>
      (sourcesByJob.get(r.id) ?? []).some((s) => inSources.some((x) => x.url === s.url)),
    );
    if (!existing) {
      existing = jobRows.find(
        (r) =>
          companyMatches(r.company, j.company) &&
          [...citySet(r.city)].some((c) => citySet(j.city).has(c)) &&
          titleMatches(r.title, j.title),
      );
    }

    const tags = j.tags ?? [];
    const matchPoints = j.matchPoints ?? [];
    const gapPoints = j.gapPoints ?? [];
    const hasOfficial = inSources.some((s) => s.channelType === "official");

    if (existing) {
      const oldSources = sourcesByJob.get(existing.id) ?? [];
      const merged: NormSource[] = [
        ...oldSources.map((s) => ({
          channelType: s.channelType,
          channelName: s.channelName,
          companyKey: s.companyKey,
          url: s.url,
          salaryText: s.salaryText,
          salaryMinK: s.salaryMinK,
          salaryMaxK: s.salaryMaxK,
        })),
      ];
      for (const s of inSources) {
        const idx = merged.findIndex((x) => x.url === s.url);
        if (idx >= 0) merged[idx] = { ...merged[idx]!, ...s, companyKey: s.companyKey ?? merged[idx]?.companyKey ?? null };
        else merged.push(s);
      }
      const picked = pickPrimaryAndSalary(merged, existing);
      const fields = {
        company: hasOfficial ? j.company : existing.company,
        title: hasOfficial ? j.title : existing.title,
        city,
        salaryText: picked.salaryText,
        salaryMinK: picked.salaryMinK,
        salaryMaxK: picked.salaryMaxK,
        salarySource: picked.salarySource,
        experience: j.experience && j.experience !== "未标注" ? j.experience : existing.experience,
        education: j.education && j.education !== "未标注" ? j.education : existing.education,
        platform: picked.platform,
        url: picked.url,
        tags: JSON.stringify(unionCap(parseArr(existing.tags), tags, 20)),
        matchPoints: JSON.stringify(unionCap(parseArr(existing.matchPoints), matchPoints, 10)),
        gapPoints: JSON.stringify(unionCap(parseArr(existing.gapPoints), gapPoints, 10)),
        outsourcingNote: j.outsourcingNote ?? existing.outsourcingNote,
        publishedDate:
          [existing.publishedDate, j.publishedDate ?? null].filter(Boolean).sort()[0] ?? null,
        lastSeenAt: seenAt,
      };
      await db.update(schema.jobs).set(fields).where(eq(schema.jobs.id, existing.id));
      Object.assign(existing, fields);
      for (const s of inSources) {
        const old = oldSources.find((x) => x.url === s.url);
        if (old) {
          await db
            .update(schema.jobSources)
            .set({
              channelType: s.channelType,
              channelName: s.channelName,
              companyKey: s.companyKey ?? old.companyKey,
              salaryText: s.salaryText ?? old.salaryText,
              salaryMinK: s.salaryMinK ?? old.salaryMinK,
              salaryMaxK: s.salaryMaxK ?? old.salaryMaxK,
              lastSeenAt: seenAt,
            })
            .where(eq(schema.jobSources.id, old.id));
        } else {
          const [ins] = await db
            .insert(schema.jobSources)
            .values({ jobId: existing.id, ...s, firstSeenAt: seenAt, lastSeenAt: seenAt })
            .returning();
          if (ins) oldSources.push(ins);
        }
      }
      sourcesByJob.set(existing.id, oldSources);
      updated += 1;
    } else {
      const picked = pickPrimaryAndSalary(inSources, j);
      const key =
        `${canonicalCompany(j.company)}|${parseTitle(j.title).core}|${parseTitle(j.title).direction}|${city}`.toLowerCase();
      const [ins] = await db
        .insert(schema.jobs)
        .values({
          dedupeKey: key,
          company: j.company,
          title: j.title,
          city,
          salaryText: picked.salaryText,
          salaryMinK: picked.salaryMinK,
          salaryMaxK: picked.salaryMaxK,
          salarySource: picked.salarySource,
          experience: j.experience || "未标注",
          education: j.education || "未标注",
          platform: picked.platform,
          url: picked.url,
          tags: JSON.stringify(tags),
          matchPoints: JSON.stringify(matchPoints),
          gapPoints: JSON.stringify(gapPoints),
          outsourcingNote: j.outsourcingNote ?? null,
          publishedDate: j.publishedDate ?? null,
          status: "pending",
          firstSeenAt: seenAt,
          lastSeenAt: seenAt,
        })
        .returning();
      if (!ins) continue;
      jobRows.push(ins);
      const rows: SourceRow[] = [];
      for (const s of inSources) {
        const [sr] = await db
          .insert(schema.jobSources)
          .values({ jobId: ins.id, ...s, firstSeenAt: seenAt, lastSeenAt: seenAt })
          .returning();
        if (sr) rows.push(sr);
      }
      sourcesByJob.set(ins.id, rows);
      added += 1;
    }
  }
  return { added, updated };
}

// ---------------------------------------------------------------------------
// Handler functions
// ---------------------------------------------------------------------------

export async function handleGetBoard() {
  const rows = await db.select().from(schema.jobs).orderBy(desc(schema.jobs.firstSeenAt));
  const sourceRows = await db.select().from(schema.jobSources);
  const sourcesByJob = new Map<number, SourceRow[]>();
  for (const s of sourceRows) {
    const arr = sourcesByJob.get(s.jobId) ?? [];
    arr.push(s);
    sourcesByJob.set(s.jobId, arr);
  }

  const today = shanghaiDate(new Date());
  const jobs = rows.map((r) => {
    const srcs = (sourcesByJob.get(r.id) ?? [])
      .slice()
      .sort((a, b) =>
        a.channelType === b.channelType
          ? b.lastSeenAt.getTime() - a.lastSeenAt.getTime()
          : a.channelType === "official"
            ? -1
            : 1,
      )
      .map((s) => ({
        channelType: s.channelType,
        channelName: s.channelName,
        companyKey: s.companyKey,
        url: s.url,
        salaryText: s.salaryText,
      }));
    const hasOfficial = srcs.some((s) => s.channelType === "official");
    const hasPlatform = srcs.some((s) => s.channelType === "platform");
    return {
      id: r.id,
      company: r.company,
      title: r.title,
      city: r.city,
      salaryText: r.salaryText,
      salaryMinK: r.salaryMinK,
      salaryMaxK: r.salaryMaxK,
      salarySource: r.salarySource,
      experience: r.experience,
      education: r.education,
      platform: r.platform,
      url: r.url,
      sourceKind: (hasOfficial && hasPlatform
        ? "both"
        : hasOfficial
          ? "official"
          : "platform") as "official" | "platform" | "both",
      sources: srcs,
      tags: parseArr(r.tags),
      matchPoints: parseArr(r.matchPoints),
      gapPoints: parseArr(r.gapPoints),
      outsourcingNote: r.outsourcingNote,
      publishedDate: r.publishedDate,
      status: r.status,
      firstSeenAt: r.firstSeenAt.toISOString(),
      lastSeenAt: r.lastSeenAt.toISOString(),
      isTodayNew: shanghaiDate(r.firstSeenAt) === today,
    };
  });

  const companyRows = await db
    .select()
    .from(schema.companySources)
    .orderBy(asc(schema.companySources.sortOrder));

  const statusByJob = new Map(rows.map((r) => [r.id, r.status]));
  const companies = companyRows.map((c) => ({
    key: c.key,
    company: c.company,
    careersUrl: c.careersUrl,
    grp: c.grp,
    rotationGroup: c.rotationGroup,
    note: c.note,
    lastCheckedAt: c.lastCheckedAt?.toISOString() ?? null,
    jobCount: new Set(
      sourceRows
        .filter(
          (s) =>
            s.channelType === "official" &&
            s.companyKey === c.key &&
            statusByJob.get(s.jobId) !== "no",
        )
        .map((s) => s.jobId),
    ).size,
  }));

  const [settingsRow] = await db.select().from(schema.settings).where(eq(schema.settings.id, 1)).limit(1);
  const settings = settingsRow
    ? {
        cities: settingsRow.cities,
        salaryFloorK: settingsRow.salaryFloorK,
        experience: settingsRow.experience,
        excludeOutsourcing: settingsRow.excludeOutsourcing,
        education: settingsRow.education,
      }
    : { ...DEFAULT_SETTINGS };

  const progress = await db.select().from(schema.skillProgress);
  const checkedMap = new Map(progress.map((p) => [p.skillKey, p.checked]));
  const skills = SKILLS.map((s) => ({
    key: s.key,
    label: s.label,
    detail: s.detail,
    jobCount: jobs.filter((j) =>
      j.tags.some((t) => s.keywords.some((k) => t.toLowerCase().includes(k.toLowerCase()))),
    ).length,
    checked: checkedMap.get(s.key) ?? false,
  }));

  const [rotRow] = await db.select().from(schema.rotationState).where(eq(schema.rotationState.id, 1)).limit(1);
  const rotation = {
    checkingGroup: (rotRow?.pendingGroup ?? null) as "A" | "B" | "C" | null,
    nextGroup: (rotRow?.nextGroup ?? "A") as "A" | "B" | "C",
    lastCompletedGroup: (rotRow?.lastCompletedGroup ?? null) as "A" | "B" | "C" | null,
  };

  return { jobs, companies, settings, skills, rotation };
}

export async function handleSetJobStatus(id: number, status: string) {
  const validStatuses = ["pending", "want", "applied", "no"] as const;
  type ValidStatus = (typeof validStatuses)[number];
  if (!validStatuses.includes(status as ValidStatus)) {
    throw new Error("invalid status");
  }
  await db
    .update(schema.jobs)
    .set({ status: status as ValidStatus })
    .where(eq(schema.jobs.id, id));
  return { ok: true };
}

export async function handleSetJobStatusBulk(ids: number[], status: string) {
  const validStatuses = ["pending", "want", "applied", "no"] as const;
  type ValidStatus = (typeof validStatuses)[number];
  if (!validStatuses.includes(status as ValidStatus)) {
    throw new Error("invalid status");
  }
  if (ids.length === 0) return { ok: true, updated: 0 };
  await db
    .update(schema.jobs)
    .set({ status: status as ValidStatus })
    .where(inArray(schema.jobs.id, ids));
  return { ok: true, updated: ids.length };
}

export async function handleSaveSettings(args: {
  cities: string;
  salaryFloorK: number;
  experience: string;
  excludeOutsourcing: boolean;
  education: string;
}) {
  const [existing] = await db.select().from(schema.settings).where(eq(schema.settings.id, 1)).limit(1);
  if (existing) {
    await db.update(schema.settings).set(args).where(eq(schema.settings.id, 1));
  } else {
    await db.insert(schema.settings).values({ id: 1, ...args });
  }
  return { ok: true };
}

export async function handleToggleSkill(key: string, checked: boolean) {
  const [existing] = await db
    .select()
    .from(schema.skillProgress)
    .where(eq(schema.skillProgress.skillKey, key))
    .limit(1);
  if (existing) {
    await db
      .update(schema.skillProgress)
      .set({ checked, updatedAt: new Date() })
      .where(eq(schema.skillProgress.skillKey, key));
  } else {
    await db.insert(schema.skillProgress).values({ skillKey: key, checked, updatedAt: new Date() });
  }
  return { ok: true };
}

export async function handleImportJobs(jobs: JobInput[]) {
  if (!Array.isArray(jobs) || jobs.length === 0) {
    return { added: 0, updated: 0, error: "jobs must be a non-empty array" };
  }
  const now = new Date();
  const result = await upsertJobs(jobs, now);
  return result;
}

export async function handleAddJob(job: JobInput) {
  const now = new Date();
  const result = await upsertJobs([job], now);
  return result;
}
