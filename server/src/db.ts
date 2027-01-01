import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import * as schema from "./schema";
import path from "path";

const DB_PATH = process.env["DB_PATH"] ?? path.join(process.cwd(), "data.db");

const sqlite = new Database(DB_PATH, { create: true });
sqlite.exec("PRAGMA journal_mode = WAL;");
sqlite.exec("PRAGMA foreign_keys = ON;");

export const db = drizzle(sqlite, { schema });

export function initDb() {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dedupe_key TEXT NOT NULL UNIQUE,
      company TEXT NOT NULL,
      title TEXT NOT NULL,
      city TEXT NOT NULL,
      salary_text TEXT NOT NULL,
      salary_min_k REAL,
      salary_max_k REAL,
      salary_source TEXT,
      experience TEXT NOT NULL DEFAULT '未标注',
      education TEXT NOT NULL DEFAULT '未标注',
      platform TEXT NOT NULL,
      url TEXT NOT NULL,
      tags TEXT NOT NULL DEFAULT '[]',
      match_points TEXT NOT NULL DEFAULT '[]',
      gap_points TEXT NOT NULL DEFAULT '[]',
      outsourcing_note TEXT,
      published_date TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      first_seen_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS job_sources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER NOT NULL,
      channel_type TEXT NOT NULL,
      channel_name TEXT NOT NULL,
      company_key TEXT,
      url TEXT NOT NULL,
      salary_text TEXT,
      salary_min_k REAL,
      salary_max_k REAL,
      first_seen_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL,
      UNIQUE (job_id, url)
    );

    CREATE TABLE IF NOT EXISTS company_sources (
      key TEXT PRIMARY KEY,
      company TEXT NOT NULL,
      careers_url TEXT NOT NULL,
      grp TEXT NOT NULL,
      tier TEXT NOT NULL,
      rotation_group TEXT NOT NULL DEFAULT 'A',
      note TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      last_checked_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS rotation_state (
      id INTEGER PRIMARY KEY,
      next_group TEXT,
      pending_group TEXT,
      last_completed_group TEXT,
      updated_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY,
      cities TEXT NOT NULL DEFAULT '',
      salary_floor_k REAL NOT NULL DEFAULT 20,
      experience TEXT NOT NULL DEFAULT '3年多',
      exclude_outsourcing INTEGER NOT NULL DEFAULT 0,
      education TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS skill_progress (
      skill_key TEXT PRIMARY KEY,
      checked INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
  `);
}
