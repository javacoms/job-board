// REST API client. All calls go to /api/* on the same origin.

const BASE = "/api";

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: body !== undefined ? { "content-type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const err = await res.text().catch(() => res.statusText);
    throw new Error(`${method} ${path} ${res.status}: ${err}`);
  }
  return res.json() as Promise<T>;
}

// ---------------------------------------------------------------------------
// Response types
// ---------------------------------------------------------------------------

export type JobStatus = "pending" | "want" | "applied" | "no";

export type JobSource = {
  channelType: "official" | "platform";
  channelName: string;
  companyKey: string | null;
  url: string;
  salaryText: string | null;
};

export type Job = {
  id: number;
  company: string;
  title: string;
  city: string;
  salaryText: string;
  salaryMinK: number | null;
  salaryMaxK: number | null;
  salarySource: string | null;
  experience: string;
  education: string;
  platform: string;
  url: string;
  sourceKind: "official" | "platform" | "both";
  sources: JobSource[];
  tags: string[];
  matchPoints: string[];
  gapPoints: string[];
  outsourcingNote: string | null;
  publishedDate: string | null;
  status: JobStatus;
  firstSeenAt: string;
  lastSeenAt: string;
  isTodayNew: boolean;
};

export type Company = {
  key: string;
  company: string;
  careersUrl: string;
  grp: "shanghai" | "bigtech";
  rotationGroup: "A" | "B" | "C";
  note: string;
  lastCheckedAt: string | null;
  jobCount: number;
};

export type Settings = {
  cities: string;
  salaryFloorK: number;
  experience: string;
  excludeOutsourcing: boolean;
  education: string;
};

export type Skill = {
  key: string;
  label: string;
  detail: string;
  jobCount: number;
  checked: boolean;
};

export type Rotation = {
  checkingGroup: "A" | "B" | "C" | null;
  nextGroup: "A" | "B" | "C";
  lastCompletedGroup: "A" | "B" | "C" | null;
};

export type Board = {
  jobs: Job[];
  companies: Company[];
  settings: Settings;
  skills: Skill[];
  rotation: Rotation;
};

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

// ---------------------------------------------------------------------------
// API methods
// ---------------------------------------------------------------------------

export const api = {
  getBoard: () => request<Board>("GET", "/board"),

  setJobStatus: (args: { id: number; status: JobStatus }) =>
    request<{ ok: boolean }>("POST", "/jobs/status", args),

  setJobStatusBulk: (args: { ids: number[]; status: JobStatus }) =>
    request<{ ok: boolean; updated: number }>("POST", "/jobs/status/bulk", args),

  saveSettings: (args: Settings) =>
    request<{ ok: boolean }>("POST", "/settings", args),

  toggleSkill: (args: { key: string; checked: boolean }) =>
    request<{ ok: boolean }>("POST", "/skills/toggle", args),

  importJobs: (jobs: JobInput[]) =>
    request<{ added: number; updated: number }>("POST", "/jobs/import", { jobs }),

  addJob: (job: JobInput) =>
    request<{ added: number; updated: number }>("POST", "/jobs", job),
};
