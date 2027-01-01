import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Board, type Job, type JobStatus, type Settings } from "./api";

const STATUS_OPTIONS: { value: JobStatus; label: string }[] = [
  { value: "pending", label: "待看" },
  { value: "want", label: "想投" },
  { value: "applied", label: "已投" },
  { value: "no", label: "不合适" },
];

const TAG_CHIP_COUNT = 12;

function fmtDate(iso: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "numeric",
    day: "numeric",
  }).format(new Date(iso));
}

function fmtDateTime(iso: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function sortJobs(a: Job, b: Job) {
  if (a.isTodayNew !== b.isTodayNew) return a.isTodayNew ? -1 : 1;
  const rank = (s: JobStatus) => (s === "want" ? 0 : s === "pending" ? 1 : s === "applied" ? 2 : 3);
  if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status);
  return (b.salaryMaxK ?? -1) - (a.salaryMaxK ?? -1);
}

export function App() {
  const queryClient = useQueryClient();
  const board = useQuery({ queryKey: ["board"], queryFn: () => api.getBoard() });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["board"] });

  const [notice, setNotice] = useState("");
  const setStatus = useMutation({
    mutationFn: (args: { id: number; status: JobStatus }) => api.setJobStatus(args),
    onError: () => setNotice("状态保存失败，请重试。"),
    onSettled: invalidate,
  });
  const toggleSkill = useMutation({
    mutationFn: (args: { key: string; checked: boolean }) => api.toggleSkill(args),
    onError: () => setNotice("清单保存失败，请重试。"),
    onSettled: invalidate,
  });

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | JobStatus>("all");
  const [cityFilter, setCityFilter] = useState("all");
  const [platformFilter, setPlatformFilter] = useState("all");
  const [salaryFilter, setSalaryFilter] = useState("all");
  const [showExcluded, setShowExcluded] = useState(false);

  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  const data = board.data;
  const targetCities = useMemo(
    () =>
      (data?.settings.cities ?? "")
        .split(/[,，、\s]+/)
        .map((c) => c.trim())
        .filter(Boolean),
    [data?.settings.cities],
  );

  const topTags = useMemo(() => {
    if (!data) return [];
    const freq = new Map<string, number>();
    for (const job of data.jobs) {
      for (const tag of job.tags) {
        freq.set(tag, (freq.get(tag) ?? 0) + 1);
      }
    }
    return [...freq.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, TAG_CHIP_COUNT)
      .map(([tag]) => tag);
  }, [data]);

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) => {
      const next = new Set(prev);
      if (next.has(tag)) next.delete(tag);
      else next.add(tag);
      return next;
    });
  };

  const clearTags = () => setSelectedTags(new Set());

  const filtered = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    return data.jobs
      .filter((j) => statusFilter === "all" || j.status === statusFilter)
      .filter((j) => cityFilter === "all" || j.city === cityFilter)
      .filter(
        (j) =>
          platformFilter === "all" ||
          (platformFilter === "official"
            ? j.sources.some((s) => s.channelType === "official")
            : j.sources.some((s) => s.channelName === platformFilter) ||
              j.platform === platformFilter),
      )
      .filter((j) => {
        if (salaryFilter === "all") return true;
        if (salaryFilter === "unknown") return j.salaryMaxK == null;
        const floor = Number(salaryFilter);
        return j.salaryMaxK != null && j.salaryMaxK >= floor;
      })
      .filter(
        (j) =>
          !q ||
          `${j.company} ${j.title} ${j.city} ${j.tags.join(" ")} ${j.sources.map((s) => s.channelName).join(" ")}`
            .toLowerCase()
            .includes(q),
      )
      .filter((j) => {
        if (selectedTags.size === 0) return true;
        return [...selectedTags].every((t) => j.tags.includes(t));
      })
      .sort(sortJobs);
  }, [data, query, statusFilter, cityFilter, platformFilter, salaryFilter, selectedTags]);

  const excludeOn = data?.settings.excludeOutsourcing ?? true;
  const isExcluded = (j: Job) => excludeOn && !!j.outsourcingNote;
  const mainJobs = filtered.filter(
    (j) => !isExcluded(j) && (targetCities.length === 0 || targetCities.includes(j.city)),
  );
  const otherJobs = filtered.filter(
    (j) => !isExcluded(j) && targetCities.length > 0 && !targetCities.includes(j.city),
  );
  const excludedJobs = filtered.filter(isExcluded);

  const cities = useMemo(
    () => [...new Set((data?.jobs ?? []).map((j) => j.city))],
    [data?.jobs],
  );
  const platforms = useMemo(
    () => [
      ...new Set(
        (data?.jobs ?? []).flatMap((j) =>
          j.sources.filter((s) => s.channelType === "platform").map((s) => s.channelName),
        ),
      ),
    ],
    [data?.jobs],
  );

  const todayNew = data?.jobs.filter((j) => j.isTodayNew).length ?? 0;
  const wantCount = data?.jobs.filter((j) => j.status === "want").length ?? 0;
  const appliedCount = data?.jobs.filter((j) => j.status === "applied").length ?? 0;
  const mainLabel = targetCities.length ? `${targetCities.join(" / ")}职位` : "全部职位";

  const bulkSetStatus = (status: JobStatus) => {
    for (const id of selectedIds) {
      setStatus.mutate({ id, status });
    }
    setSelectedIds(new Set());
  };

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const clearSelection = () => setSelectedIds(new Set());

  const renderJob = (job: Job) => (
    <JobCard
      key={job.id}
      job={job}
      onStatus={(status) => setStatus.mutate({ id: job.id, status })}
      selected={selectedIds.has(job.id)}
      onToggleSelect={() => toggleSelect(job.id)}
    />
  );

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <main className="mx-auto w-full max-w-3xl px-4 pb-10">
        {/* 概览 */}
        <section aria-label="概览" className="pt-4">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-sm text-[var(--dim)]">
                {targetCities.length ? `主要看${targetCities.join("、")}` : "跨平台职位汇总"}
              </p>
              <h1 className="mt-1 text-2xl font-bold">今天有什么能投的？</h1>
            </div>
            <button
              type="button"
              onClick={invalidate}
              className="flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--cta)] px-4 py-2.5 text-base font-semibold text-[var(--on-cta)]"
            >
              <RefreshIcon spinning={board.isFetching} />
              {board.isFetching ? "加载中…" : "刷新"}
            </button>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            <Stat label="今日新增" value={todayNew} accent />
            <Stat label="想投" value={wantCount} />
            <Stat label="已投" value={appliedCount} />
          </div>
          {notice && (
            <p role="status" className="mt-2 text-sm text-[var(--accent)]">
              {notice}
            </p>
          )}
          <p className="mt-2 text-xs leading-5 text-[var(--dim)]">
            投递前请在原平台复核是否仍在招；薪资未披露的不会估算。
          </p>
        </section>

        {board.isPending && <p className="py-10 text-center text-sm text-[var(--dim)]">加载中…</p>}
        {board.error && (
          <p className="py-10 text-center text-sm text-red-600">
            加载失败，请稍后再试。
          </p>
        )}

        {data && (
          <>
            <SettingsPanel settings={data.settings} onSaved={invalidate} />

            {/* 筛选 */}
            <section aria-label="筛选" className="mt-5">
              <input
                aria-label="搜索公司、职位或技术"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索公司 / 职位 / 技术"
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm"
              />
              <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="按状态筛选">
                {[{ value: "all" as const, label: "全部" }, ...STATUS_OPTIONS].map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    aria-pressed={statusFilter === o.value}
                    onClick={() => setStatusFilter(o.value)}
                    className={`rounded-full px-4 py-2.5 text-base ${
                      statusFilter === o.value
                        ? "bg-[var(--accent)] font-semibold text-[var(--on-accent)]"
                        : "bg-[var(--surface)] text-[var(--dim)]"
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <Select
                  label="城市"
                  value={cityFilter}
                  onChange={setCityFilter}
                  options={[{ value: "all", label: "全部城市" }, ...cities.map((c) => ({ value: c, label: c }))]}
                />
                <Select
                  label="平台"
                  value={platformFilter}
                  onChange={setPlatformFilter}
                  options={[
                    { value: "all", label: "全部渠道" },
                    { value: "official", label: "公司官网" },
                    ...platforms.map((p) => ({ value: p, label: p })),
                  ]}
                />
                <Select
                  label="薪资"
                  value={salaryFilter}
                  onChange={setSalaryFilter}
                  options={[
                    { value: "all", label: "全部薪资" },
                    { value: "20", label: "上限 ≥20K" },
                    { value: "25", label: "上限 ≥25K" },
                    { value: "unknown", label: "薪资未披露" },
                  ]}
                />
              </div>

              {/* 技术标签多选 */}
              {topTags.length > 0 && (
                <div className="mt-3" role="group" aria-label="按技术标签筛选">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {topTags.map((tag) => {
                      const active = selectedTags.has(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleTag(tag)}
                          className={`rounded-full px-3 py-2 text-sm font-medium ${
                            active
                              ? "bg-[var(--secondary)] font-semibold text-[var(--on-accent)]"
                              : "bg-[var(--muted)] text-[var(--dim)]"
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                    {selectedTags.size > 0 && (
                      <button
                        type="button"
                        onClick={clearTags}
                        className="rounded-full border border-[var(--border)] px-3 py-2 text-sm text-[var(--dim)]"
                      >
                        清除标签
                      </button>
                    )}
                  </div>
                  {selectedTags.size > 0 && (
                    <p className="mt-1.5 text-xs text-[var(--dim)]">
                      已选 {selectedTags.size} 个标签 · 同时包含所有选中标签才显示
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* 批量操作条 */}
            {selectedIds.size > 0 && (
              <div
                role="region"
                aria-label="批量操作"
                className="sticky top-2 z-10 mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 shadow-md"
              >
                <span className="text-sm font-semibold text-[var(--text)]">
                  已选 {selectedIds.size} 条
                </span>
                <span className="mx-1 text-[var(--border)]">|</span>
                {STATUS_OPTIONS.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    onClick={() => bulkSetStatus(o.value)}
                    className={`rounded-full px-3.5 py-2 text-sm font-semibold ${
                      o.value === "applied"
                        ? "bg-blue-600 text-white"
                        : o.value === "no"
                          ? "bg-neutral-500 text-white"
                          : "bg-[var(--accent)] text-[var(--on-accent)]"
                    }`}
                  >
                    批量{o.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={clearSelection}
                  className="ml-auto rounded-full border border-[var(--border)] px-3.5 py-2 text-sm text-[var(--dim)]"
                >
                  取消选择
                </button>
              </div>
            )}

            {/* 主列表 */}
            <section aria-label={mainLabel} className="mt-6">
              <h2 className="text-lg font-bold">
                {mainLabel}
                <span className="ml-2 text-sm font-normal text-[var(--dim)]">{mainJobs.length} 条</span>
              </h2>
              {mainJobs.length === 0 ? (
                <p className="mt-3 rounded-xl bg-[var(--surface)] px-4 py-6 text-center text-sm text-[var(--dim)]">
                  当前筛选下没有职位。换个筛选，或导入职位数据。
                </p>
              ) : (
                <div className="mt-3 space-y-3">{mainJobs.map(renderJob)}</div>
              )}
            </section>

            {otherJobs.length > 0 && (
              <section aria-label="其他城市参考" className="mt-8">
                <h2 className="text-lg font-bold">
                  其他城市参考
                  <span className="ml-2 text-sm font-normal text-[var(--dim)]">
                    {otherJobs.length} 条 · 看行情和技术要求用
                  </span>
                </h2>
                <div className="mt-3 space-y-3">{otherJobs.map(renderJob)}</div>
              </section>
            )}

            {excludedJobs.length > 0 && (
              <section aria-label="已排除" className="mt-8">
                <button
                  type="button"
                  aria-expanded={showExcluded}
                  onClick={() => setShowExcluded((v) => !v)}
                  className="flex w-full items-center justify-between rounded-xl bg-[var(--surface)] px-4 py-3 text-left"
                >
                  <span className="font-bold">
                    已排除（外包 / 驻场）
                    <span className="ml-2 text-sm font-normal text-[var(--dim)]">
                      {excludedJobs.length} 条
                    </span>
                  </span>
                  <span aria-hidden className="text-[var(--dim)]">{showExcluded ? "收起" : "展开"}</span>
                </button>
                {showExcluded && <div className="mt-3 space-y-3">{excludedJobs.map(renderJob)}</div>}
              </section>
            )}

            {/* 公司官网名单 */}
            <CompaniesSection companies={data.companies} rotation={data.rotation} />

            {/* 技术栈信号 */}
            <section aria-label="技术栈信号" className="mt-8">
              <h2 className="text-lg font-bold">技术栈信号</h2>
              <p className="mt-1 text-sm text-[var(--dim)]">
                在招职位高频要求的技能。勾掉已掌握的，剩下的就是补齐清单。
              </p>
              <div className="mt-3 rounded-xl bg-[var(--surface)] px-4 py-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-semibold">补齐进度</span>
                  <span className="tabular-nums text-[var(--dim)]">
                    已确认 {data.skills.filter((s) => s.checked).length} / {data.skills.length} 项
                  </span>
                </div>
                <div
                  className="mt-2 h-2.5 overflow-hidden rounded-full bg-[var(--muted)]"
                  role="progressbar"
                  aria-label="技术栈补齐进度"
                  aria-valuemin={0}
                  aria-valuemax={data.skills.length}
                  aria-valuenow={data.skills.filter((s) => s.checked).length}
                >
                  <div
                    className="h-full rounded-full bg-[var(--cta)]"
                    style={{
                      width: `${data.skills.length ? (data.skills.filter((s) => s.checked).length / data.skills.length) * 100 : 0}%`,
                    }}
                  />
                </div>
              </div>
              <div className="mt-3 overflow-hidden rounded-xl bg-[var(--surface)]">
                {data.skills.map((s, i) => {
                  const maxCount = Math.max(1, ...data.skills.map((x) => x.jobCount));
                  return (
                    <label
                      key={s.key}
                      className={`flex min-h-11 cursor-pointer items-start gap-3 px-4 py-3 ${
                        i > 0 ? "border-t border-[var(--border)]" : ""
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={s.checked}
                        aria-label={`已掌握：${s.label}`}
                        onChange={(e) => toggleSkill.mutate({ key: s.key, checked: e.target.checked })}
                        className="mt-1 h-6 w-6 shrink-0 accent-[var(--cta)]"
                      />
                      <span className="min-w-0 flex-1">
                        <span className={`block text-base font-semibold ${s.checked ? "text-[var(--dim)] line-through" : ""}`}>
                          {s.label}
                        </span>
                        <span className="mt-1.5 flex items-center gap-2">
                          <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--muted)]" aria-hidden>
                            <span
                              className="block h-full rounded-full bg-[var(--secondary)]"
                              style={{ width: `${(s.jobCount / maxCount) * 100}%` }}
                            />
                          </span>
                          <span className="shrink-0 text-sm tabular-nums text-[var(--dim)]">
                            {s.jobCount} 条职位提到
                          </span>
                        </span>
                        <span className="mt-1 block text-sm leading-6 text-[var(--dim)]">
                          {s.checked ? "已确认掌握" : `待确认 / 待补齐 · ${s.detail}`}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}

function CompaniesSection({
  companies,
  rotation,
}: {
  companies: Board["companies"];
  rotation: Board["rotation"];
}) {
  const [expanded, setExpanded] = useState(false);
  const groups = (["A", "B", "C"] as const).map((g) => ({
    group: g,
    list: companies.filter((c) => c.rotationGroup === g),
  }));
  const checkedCount = companies.filter((c) => c.lastCheckedAt).length;
  const nextList = groups.find((x) => x.group === rotation.nextGroup)?.list ?? [];
  const checkingList = rotation.checkingGroup
    ? (groups.find((x) => x.group === rotation.checkingGroup)?.list ?? [])
    : [];
  const names = (list: Board["companies"]) => list.map((c) => c.company).join("、");
  const renderGroup = (group: "A" | "B" | "C", list: Board["companies"]) => (
    <div key={group} className="mt-3">
      <h3 className="flex flex-wrap items-center gap-2 text-sm font-bold text-[var(--dim)]">
        {group} 组
        <span className="font-normal">{list.length} 家</span>
        {rotation.checkingGroup === group && (
          <span className="rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--warn-text)]">
            正在查
          </span>
        )}
        {rotation.nextGroup === group && (
          <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-xs font-semibold text-[var(--on-accent)]">
            下一次查
          </span>
        )}
      </h3>
      <div className="mt-2 overflow-hidden rounded-xl bg-[var(--surface)]">
        {list.map((c, i) => (
          <div
            key={c.key}
            className={`flex items-center gap-3 px-4 py-3 ${i > 0 ? "border-t border-[var(--border)]" : ""}`}
          >
            <div className="min-w-0 flex-1">
              <p className="text-base font-semibold">
                {c.company}
                <span className="ml-2 rounded-full bg-[var(--muted)] px-2 py-0.5 align-middle text-xs font-semibold text-[var(--dim)]">
                  {c.rotationGroup} 组
                </span>
                <span className="ml-2 text-sm font-normal tabular-nums text-[var(--dim)]">
                  匹配职位 {c.jobCount} 条
                </span>
              </p>
              <p className="mt-0.5 text-sm leading-5 text-[var(--dim)]">
                {c.note} · 最近检查：
                {c.lastCheckedAt ? fmtDateTime(c.lastCheckedAt) : "尚未检查"}
              </p>
            </div>
            <a
              href={c.careersUrl}
              target="_blank"
              rel="noreferrer"
              aria-label={`打开 ${c.company} 官网招聘页`}
              className="flex min-h-11 shrink-0 items-center gap-1 rounded-full border-2 border-[var(--accent)] px-3.5 py-2 text-sm font-semibold text-[var(--accent)]"
            >
              官网招聘 <ExternalIcon />
            </a>
          </div>
        ))}
      </div>
    </div>
  );
  return (
    <section aria-label="公司官网名单" className="mt-8">
      <div className="flex items-end justify-between gap-3">
        <h2 className="text-lg font-bold">
          公司官网名单
          <span className="ml-2 text-sm font-normal text-[var(--dim)]">
            已收录 {companies.length} 家
          </span>
        </h2>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="shrink-0 rounded-full bg-[var(--surface)] px-4 py-2 text-base font-medium text-[var(--accent)]"
        >
          {expanded ? "收起" : "展开名单"}
        </button>
      </div>
      <p className="mt-1 text-sm leading-6 text-[var(--dim)]">
        已收录 {companies.length} 家官网入口，分 A/B/C 三组，已实际检查过 {checkedCount} 家。
        {rotation.checkingGroup
          ? `正在查 ${rotation.checkingGroup} 组（${names(checkingList)}）；下一次查 ${rotation.nextGroup} 组（${names(nextList)}）。`
          : `下一次标记查 ${rotation.nextGroup} 组（${names(nextList)}）。`}
      </p>
      {expanded && <>{groups.map((x) => renderGroup(x.group, x.list))}</>}
    </section>
  );
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div className="rounded-xl bg-[var(--surface)] px-3 py-3 text-center">
      <div className={`text-2xl font-bold tabular-nums ${accent && value > 0 ? "text-[var(--warn-text)]" : ""}`}>
        {value}
      </div>
      <div className="mt-0.5 text-xs text-[var(--dim)]">{label}</div>
    </div>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="block">
      <span className="sr-only">{label}</span>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 py-2 text-sm"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function JobCard({
  job,
  onStatus,
  selected,
  onToggleSelect,
}: {
  job: Job;
  onStatus: (s: JobStatus) => void;
  selected: boolean;
  onToggleSelect: () => void;
}) {
  const [expanded, setExpanded] = useState(!!job.outsourcingNote);
  return (
    <article
      className={`rounded-xl bg-[var(--surface)] p-4 ${selected ? "ring-2 ring-[var(--secondary)]" : ""}`}
    >
      <div className="flex items-start gap-3">
        <label className="mt-1 flex shrink-0 items-center" aria-label={`选择 ${job.company} ${job.title}`}>
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggleSelect}
            onClick={(e) => e.stopPropagation()}
            className="h-5 w-5 accent-[var(--secondary)]"
          />
        </label>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-lg font-bold leading-7">
                {job.title}
                {job.isTodayNew && (
                  <span className="ml-2 whitespace-nowrap rounded-full bg-[var(--warn-bg)] px-2 py-0.5 align-middle text-xs font-semibold text-[var(--warn-text)]">
                    今日新增
                  </span>
                )}
              </h3>
              <p className="mt-0.5 text-base text-[var(--dim)]">
                {job.company} · {job.city} · {job.experience} · {job.education}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <div className="text-lg font-bold tabular-nums text-[var(--accent)]">{job.salaryText}</div>
              <div className="mt-0.5 text-xs text-[var(--dim)]">
                {job.salaryText !== "未披露" && job.salarySource
                  ? `${job.salarySource}标注`
                  : job.platform}
              </div>
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <span
              className={`rounded-full px-2.5 py-1 text-sm font-semibold ${
                job.sourceKind === "platform"
                  ? "bg-[var(--muted)] text-[var(--dim)]"
                  : "bg-[var(--accent)] text-[var(--on-accent)]"
              }`}
            >
              {job.sourceKind === "both"
                ? "官网+平台"
                : job.sourceKind === "official"
                  ? "官网直达"
                  : "平台"}
            </span>
            {job.tags.map((t) => (
              <span key={t} className="rounded-full bg-[var(--muted)] px-2.5 py-1 text-sm">
                {t}
              </span>
            ))}
            {job.outsourcingNote ? (
              <span className="rounded-full bg-[var(--danger-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--danger-text)]">
                疑似外包/驻场
              </span>
            ) : (
              <span className="rounded-full bg-[var(--muted)] px-2.5 py-1 text-sm text-[var(--dim)]">
                性质待确认
              </span>
            )}
          </div>

          {job.sources.length > 1 && (
            <p className="mt-2 text-sm leading-6 text-[var(--dim)]">
              {job.sourceKind === "both"
                ? `官网+${job.sources
                    .filter((s) => s.channelType === "platform")
                    .map((s) => s.channelName)
                    .join("、")}等 ${job.sources.length} 个渠道在招，已合并为一条，优先官网投递`
                : `${job.sources.map((s) => s.channelName).join("、")}等 ${job.sources.length} 个渠道在招，已合并为一条`}
            </p>
          )}
          {job.outsourcingNote && (
            <p className="mt-2 text-sm leading-6 text-[var(--danger-text)]">排除依据：{job.outsourcingNote}</p>
          )}
          {job.matchPoints.length > 0 && (
            <p className="mt-2.5 text-base leading-6">
              <span className="font-semibold text-[var(--accent)]">匹配 </span>
              {job.matchPoints.join("；")}
            </p>
          )}
          {expanded && job.gapPoints.length > 0 && (
            <p className="mt-1 text-base leading-6 text-[var(--dim)]">
              <span className="font-semibold">差距 </span>
              {job.gapPoints.join("；")}
            </p>
          )}
          {expanded && (
            <p className="mt-2 text-sm text-[var(--dim)]">
              {job.publishedDate ? `发布 ${job.publishedDate} · ` : ""}
              首次发现 {fmtDate(job.firstSeenAt)} · 最近发现 {fmtDate(job.lastSeenAt)} · 投递前在原平台复核在招状态
            </p>
          )}
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={`${expanded ? "收起" : "展开"} ${job.company} ${job.title} 的差距与详情`}
            onClick={() => setExpanded((v) => !v)}
            className="mt-1 flex items-center gap-1 text-base font-medium text-[var(--accent)]"
          >
            {expanded ? "收起详情" : "差距与详情"}
            <ChevronIcon open={expanded} />
          </button>

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {STATUS_OPTIONS.map((o) => (
              <button
                key={o.value}
                type="button"
                aria-pressed={job.status === o.value}
                aria-label={`把 ${job.company} ${job.title} 标为${o.label}`}
                onClick={() => onStatus(o.value)}
                className={`rounded-full px-4 py-2.5 text-base ${
                  job.status === o.value
                    ? o.value === "applied"
                      ? "bg-blue-600 font-semibold text-white"
                      : o.value === "no"
                        ? "bg-neutral-500 font-semibold text-white"
                        : "bg-[var(--accent)] font-semibold text-[var(--on-accent)]"
                    : "bg-[var(--muted)] text-[var(--dim)]"
                }`}
              >
                {o.label}
              </button>
            ))}
            <a
              href={job.url}
              target="_blank"
              rel="noreferrer"
              aria-label={`打开 ${job.company} ${job.title} 的${job.sourceKind === "platform" ? "原始职位链接" : "官网投递链接"}`}
              className="ml-auto flex min-h-11 items-center gap-1 rounded-full border-2 border-[var(--accent)] px-4 py-2.5 text-base font-semibold text-[var(--accent)]"
            >
              {job.sourceKind === "platform" ? "原始链接" : "官网投递"} <ExternalIcon />
            </a>
          </div>
          {job.sources.filter((s) => s.url !== job.url).length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="text-sm text-[var(--dim)]">其他渠道：</span>
              {job.sources
                .filter((s) => s.url !== job.url)
                .map((s) => (
                  <a
                    key={s.url}
                    href={s.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`打开 ${job.company} ${job.title} 的${s.channelName}链接`}
                    className="flex min-h-11 items-center gap-1 rounded-full bg-[var(--muted)] px-3.5 py-2 text-sm font-medium text-[var(--accent)]"
                  >
                    {s.channelName}链接 <ExternalIcon />
                  </a>
                ))}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

function SettingsPanel({
  settings,
  onSaved,
}: {
  settings: Settings;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [cities, setCities] = useState(settings.cities);
  const [floor, setFloor] = useState(String(settings.salaryFloorK));
  const [experience, setExperience] = useState(settings.experience);
  const [education, setEducation] = useState(settings.education);
  const [exclude, setExclude] = useState(settings.excludeOutsourcing);
  const [msg, setMsg] = useState("");
  const dirty = useRef(false);

  useEffect(() => {
    if (!dirty.current) {
      setCities(settings.cities);
      setFloor(String(settings.salaryFloorK));
      setExperience(settings.experience);
      setEducation(settings.education);
      setExclude(settings.excludeOutsourcing);
    }
  }, [settings]);

  const save = useMutation({
    mutationFn: () =>
      api.saveSettings({
        cities: cities.trim(),
        salaryFloorK: Number(floor) || 0,
        experience: experience.trim(),
        excludeOutsourcing: exclude,
        education: education.trim(),
      }),
    onSuccess: () => {
      dirty.current = false;
      setMsg("已保存。");
      onSaved();
    },
    onError: () => setMsg("保存失败，请重试。"),
  });

  const touch = () => {
    dirty.current = true;
    setMsg("");
  };

  return (
    <section aria-label="筛选条件设置" className="mt-5 rounded-xl bg-[var(--surface)]">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-3 text-left"
      >
        <span className="text-sm">
          <span className="font-bold">筛选条件设置</span>
          <span className="ml-2 text-[var(--dim)]">
            {settings.cities || "城市未填"} · 薪资下限 {settings.salaryFloorK}K ·{" "}
            {settings.excludeOutsourcing ? "排除外包驻场" : "不排除外包驻场"}
          </span>
        </span>
        <span aria-hidden className="shrink-0 text-[var(--dim)]">{open ? "收起" : "修改"}</span>
      </button>
      {!settings.cities && (
        <p className="px-4 pb-3 text-base font-semibold text-[var(--warn-text)]">
          还没填目标城市——填上城市后主列表会只显示目标城市职位。
        </p>
      )}
      {open && (
        <form
          className="space-y-3 px-4 pb-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Field label="目标城市（多个用逗号分隔，如 城市名,城市名）">
            <input
              aria-label="目标城市"
              value={cities}
              onChange={(e) => { touch(); setCities(e.target.value); }}
              placeholder="如 城市名"
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
            />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="薪资下限（K/月）">
              <input
                aria-label="薪资下限"
                inputMode="decimal"
                value={floor}
                onChange={(e) => { touch(); setFloor(e.target.value); }}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
              />
            </Field>
            <Field label="经验">
              <input
                aria-label="经验"
                value={experience}
                onChange={(e) => { touch(); setExperience(e.target.value); }}
                placeholder="如 3年多"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
              />
            </Field>
          </div>
          <Field label="学历（选填）">
            <input
              aria-label="学历"
              value={education}
              onChange={(e) => { touch(); setEducation(e.target.value); }}
              placeholder="如 本科"
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
            />
          </Field>
          <label className="flex cursor-pointer items-center gap-2.5 text-sm">
            <input
              type="checkbox"
              checked={exclude}
              aria-label="排除外包驻场"
              onChange={(e) => { touch(); setExclude(e.target.checked); }}
              className="h-5 w-5 accent-[var(--accent)]"
            />
            排除外包 / 驻场（有明确文本依据的放进「已排除」区）
          </label>
          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={save.isPending}
              className="rounded-full bg-[var(--cta)] px-5 py-2.5 text-base font-semibold text-[var(--on-cta)] disabled:opacity-50"
            >
              {save.isPending ? "保存中…" : "保存条件"}
            </button>
            {msg && <span role="status" className="text-sm text-[var(--dim)]">{msg}</span>}
          </div>
        </form>
      )}
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-[var(--dim)]">{label}</span>
      {children}
    </label>
  );
}

function RefreshIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={spinning ? "animate-spin" : ""}>
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 3v6h-6" />
    </svg>
  );
}

function ExternalIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <path d="M15 3h6v6" />
      <path d="M10 14 21 3" />
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ transform: open ? "rotate(180deg)" : undefined }}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
