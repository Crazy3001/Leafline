// A small stand-in for Cloudflare D1 on Node's built-in SQLite, so the Worker's handlers can be
// tested end to end against the real migrations without workerd. Covers only what the Worker uses.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

type Value = string | number | null | Uint8Array;

class Statement {
  constructor(
    private db: DatabaseSync,
    private sql: string,
    private args: Value[] = [],
  ) {}
  bind(...args: Value[]) {
    return new Statement(this.db, this.sql, args);
  }
  private rows(): Record<string, unknown>[] {
    return this.db.prepare(this.sql).all(...this.args) as Record<string, unknown>[];
  }
  async first<T>(): Promise<T | null> {
    return (this.rows()[0] as T) ?? null;
  }
  async all<T>() {
    return { results: this.rows() as T[], success: true, meta: {} };
  }
  async run() {
    if (/\bRETURNING\b/i.test(this.sql)) {
      const rows = this.rows();
      return { success: true, results: rows, meta: { changes: rows.length } };
    }
    const r = this.db.prepare(this.sql).run(...this.args);
    return { success: true, results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
}

export class FakeD1 {
  readonly db = new DatabaseSync(':memory:');
  constructor() {
    this.db.exec('PRAGMA foreign_keys = ON');
    const dir = join(import.meta.dirname, '..', 'migrations');
    for (const file of readdirSync(dir).sort()) this.db.exec(readFileSync(join(dir, file), 'utf8'));
  }
  prepare(sql: string) {
    return new Statement(this.db, sql);
  }
  async batch(statements: Statement[]) {
    this.db.exec('BEGIN');
    try {
      const out = [];
      for (const s of statements) out.push(await s.run());
      this.db.exec('COMMIT');
      return out;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  async exec(sql: string) {
    this.db.exec(sql);
  }
}
