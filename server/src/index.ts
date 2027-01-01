import { initDb } from "./db";
import {
  handleAddJob,
  handleGetBoard,
  handleImportJobs,
  handleSaveSettings,
  handleSetJobStatus,
  handleSetJobStatusBulk,
  handleToggleSkill,
} from "./handlers";
import type { JobInput } from "./handlers";
import path from "path";
import { readFileSync, existsSync } from "fs";

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

initDb();

const PORT = Number(process.env["PORT"] ?? 3000);
const CLIENT_DIST = path.join(import.meta.dir, "../../client/dist");

// ---------------------------------------------------------------------------
// Static file helpers
// ---------------------------------------------------------------------------

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript",
  ".mjs": "application/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
};

function serveStatic(urlPath: string): Response | null {
  // Strip query string
  const cleanPath = urlPath.split("?")[0]!;
  const ext = path.extname(cleanPath);
  const mime = MIME[ext] ?? "application/octet-stream";

  // Try exact path first, then index.html fallback
  const candidates = [
    path.join(CLIENT_DIST, cleanPath),
    path.join(CLIENT_DIST, cleanPath, "index.html"),
  ];
  for (const p of candidates) {
    if (existsSync(p)) {
      try {
        const body = readFileSync(p);
        return new Response(body, { headers: { "content-type": mime } });
      } catch {
        // fall through
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// JSON helpers
// ---------------------------------------------------------------------------

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function parseBody(req: Request): Promise<unknown> {
  const ct = req.headers.get("content-type") ?? "";
  if (ct.includes("application/json")) {
    return req.json();
  }
  return {};
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    const { pathname } = url;
    const method = req.method.toUpperCase();

    // CORS for local dev
    if (method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
          "access-control-allow-headers": "content-type",
        },
      });
    }

    const corsHeaders = { "access-control-allow-origin": "*" };

    // API routes
    if (pathname.startsWith("/api/")) {
      try {
        let result: unknown;

        if (method === "GET" && pathname === "/api/board") {
          result = await handleGetBoard();

        } else if (method === "POST" && pathname === "/api/jobs/status") {
          const body = (await parseBody(req)) as { id: number; status: string };
          if (!body.id || !body.status) return json({ error: "id and status required" }, 400);
          result = await handleSetJobStatus(body.id, body.status);

        } else if (method === "POST" && pathname === "/api/jobs/status/bulk") {
          const body = (await parseBody(req)) as { ids: number[]; status: string };
          if (!Array.isArray(body.ids) || !body.status) return json({ error: "ids[] and status required" }, 400);
          result = await handleSetJobStatusBulk(body.ids, body.status);

        } else if (method === "POST" && pathname === "/api/settings") {
          const body = (await parseBody(req)) as {
            cities?: string;
            salaryFloorK?: number;
            experience?: string;
            excludeOutsourcing?: boolean;
            education?: string;
          };
          result = await handleSaveSettings({
            cities: String(body.cities ?? ""),
            salaryFloorK: Number(body.salaryFloorK ?? 20),
            experience: String(body.experience ?? ""),
            excludeOutsourcing: Boolean(body.excludeOutsourcing ?? false),
            education: String(body.education ?? ""),
          });

        } else if (method === "POST" && pathname === "/api/skills/toggle") {
          const body = (await parseBody(req)) as { key: string; checked: boolean };
          if (!body.key) return json({ error: "key required" }, 400);
          result = await handleToggleSkill(body.key, Boolean(body.checked));

        } else if (method === "POST" && pathname === "/api/jobs/import") {
          const body = (await parseBody(req)) as { jobs: JobInput[] };
          result = await handleImportJobs(body.jobs ?? []);

        } else if (method === "POST" && pathname === "/api/jobs") {
          const body = (await parseBody(req)) as JobInput;
          result = await handleAddJob(body);

        } else {
          return json({ error: "not found" }, 404);
        }

        return new Response(JSON.stringify(result), {
          headers: { "content-type": "application/json", ...corsHeaders },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[api error]", msg);
        return new Response(JSON.stringify({ error: msg }), {
          status: 500,
          headers: { "content-type": "application/json", ...corsHeaders },
        });
      }
    }

    // Static files
    const staticRes = serveStatic(pathname === "/" ? "/index.html" : pathname);
    if (staticRes) return staticRes;

    // SPA fallback
    const fallback = serveStatic("/index.html");
    if (fallback) return fallback;

    return new Response("Not found", { status: 404 });
  },
});

console.log(`Job board running at http://localhost:${server.port}`);
