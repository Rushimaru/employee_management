import dns from 'node:dns';
import { MongoClient } from 'mongodb';

export class MongoDatabase {
  constructor(mongoUri, dbName) {
    this.mongoUri = mongoUri;
    this.client = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 5000 });
    this.dbName = dbName;
  }

  async connect() {
    try {
      await this.client.connect();
    } catch (err) {
      const msg = String(err?.message || '');
      const isSrvDnsErr =
        this.mongoUri.startsWith('mongodb+srv://') &&
        (err?.syscall === 'querySrv' || msg.includes('querySrv'));
      if (!isSrvDnsErr) {
        throw err;
      }
      // On Windows/ISP networks where default DNS refuses SRV lookups, fall back to public resolvers.
      try {
        await this.client.close();
      } catch {
        // Ignore close error on failed initial connect
      }
      dns.setServers(['8.8.8.8', '1.1.1.1']);
      this.client = new MongoClient(this.mongoUri, { serverSelectionTimeoutMS: 7000 });
      await this.client.connect();
    }
    this.db = this.client.db(this.dbName);
    this.employees = this.db.collection('employees');
    this.settings = this.db.collection('settings');
    this.adminAuth = this.db.collection('admin_auth');
    this.sessions = this.db.collection('sessions');
    this.activityDaily = this.db.collection('activity_daily');
    this.workRecords = this.db.collection('work_records');
    this.workScreenshots = this.db.collection('work_screenshots');

    // Migrate away from legacy unique (employee_id, work_date) index so multiple projects per day are allowed.
    try {
      await this.workRecords.dropIndex('employee_id_1_work_date_1');
    } catch {
      // Index may not exist or already non-unique
    }

    await Promise.all([
      this.employees.createIndex({ employee_id: 1 }, { unique: true }),
      this.employees.createIndex({ pc_id: 1 }, { unique: true }),
      this.employees.createIndex({ name: 1 }),
      this.sessions.createIndex({ session_id: 1 }, { unique: true }),
      this.sessions.createIndex({ employee_id: 1, work_date: 1 }),
      this.sessions.createIndex({ login_at: -1 }),
      this.sessions.createIndex({ work_date: -1, login_at: -1 }),
      this.sessions.createIndex({ employee_id: 1, login_at: -1 }),
      this.activityDaily.createIndex({ employee_id: 1, work_date: 1 }, { unique: true }),
      this.activityDaily.createIndex({ work_date: -1, employee_name: 1 }),
      this.workRecords.createIndex({ record_id: 1 }, { unique: true }),
      this.workRecords.createIndex({ employee_id: 1, work_date: 1 }),
      this.workRecords.createIndex({ work_date: -1, employee_name: 1 }),
      this.workScreenshots.createIndex({ screenshot_id: 1 }, { unique: true }),
      this.workScreenshots.createIndex({ employee_id: 1, work_date: 1 }),
      this.workScreenshots.createIndex({ captured_at: -1 }),
      this.workScreenshots.createIndex({ work_date: -1, captured_at: -1 }),
      this.workScreenshots.createIndex({ employee_id: 1, captured_at: -1 }),
    ]);
  }

  async close() {
    await this.client.close();
  }
}

class InMemoryCursor {
  constructor(docs) {
    this._docs = docs;
  }

  sort(sortSpec) {
    const entries = Object.entries(sortSpec || {});
    this._docs.sort((a, b) => {
      for (const [key, dir] of entries) {
        const av = String(a?.[key] ?? '');
        const bv = String(b?.[key] ?? '');
        if (av < bv) return dir < 0 ? 1 : -1;
        if (av > bv) return dir < 0 ? -1 : 1;
      }
      return 0;
    });
    return this;
  }

  limit(n) {
    this._docs = this._docs.slice(0, n);
    return this;
  }

  async toArray() {
    return this._docs;
  }
}

export class InMemoryCollection {
  constructor() {
    this._docs = [];
  }

  _matches(doc, query = {}) {
    return Object.entries(query).every(([k, v]) => {
      if (v && typeof v === 'object') {
        if ('$ne' in v) return doc[k] !== v.$ne;
        if (Array.isArray(v.$in)) return v.$in.includes(doc[k]);
        if (v.$regex !== undefined) {
          const rx = v.$regex instanceof RegExp ? v.$regex : new RegExp(v.$regex, v.$options || '');
          return rx.test(String(doc[k] ?? ''));
        }
      }
      return doc[k] === v;
    });
  }

  _project(doc, options) {
    const copy = structuredClone(doc);
    if (options?.projection?._id === 0) {
      delete copy._id;
    }
    return copy;
  }

  async findOne(query, options) {
    const found = this._docs.find((d) => this._matches(d, query));
    return found ? this._project(found, options) : null;
  }

  find(query = {}, options) {
    const matched = this._docs
      .filter((d) => this._matches(d, query))
      .map((d) => this._project(d, options));
    return new InMemoryCursor(matched);
  }

  async insertOne(doc) {
    this._docs.push(structuredClone(doc));
  }

  _applyUpdate(target, update = {}) {
    if (update.$set) {
      Object.assign(target, structuredClone(update.$set));
    }
    if (update.$unset) {
      for (const k of Object.keys(update.$unset)) {
        delete target[k];
      }
    }
  }

  async updateOne(query, update, options = {}) {
    let target = this._docs.find((d) => this._matches(d, query));
    if (!target) {
      if (!options.upsert) {
        return { matchedCount: 0, modifiedCount: 0 };
      }
      target = structuredClone(query);
      if (update.$setOnInsert) {
        Object.assign(target, structuredClone(update.$setOnInsert));
      }
      this._docs.push(target);
    }
    this._applyUpdate(target, update);
    return { matchedCount: 1, modifiedCount: 1 };
  }

  async updateMany(query = {}, update = {}) {
    let count = 0;
    for (const target of this._docs) {
      if (this._matches(target, query)) {
        this._applyUpdate(target, update);
        count += 1;
      }
    }
    return { matchedCount: count, modifiedCount: count };
  }

  async deleteOne(query) {
    const idx = this._docs.findIndex((d) => this._matches(d, query));
    if (idx === -1) {
      return { deletedCount: 0 };
    }
    this._docs.splice(idx, 1);
    return { deletedCount: 1 };
  }

  async deleteMany(query = {}) {
    const before = this._docs.length;
    this._docs = this._docs.filter((d) => !this._matches(d, query));
    return { deletedCount: before - this._docs.length };
  }
}

export class InMemoryMongoDatabase {
  constructor() {
    this.employees = new InMemoryCollection();
    this.settings = new InMemoryCollection();
    this.adminAuth = new InMemoryCollection();
    this.sessions = new InMemoryCollection();
    this.activityDaily = new InMemoryCollection();
    this.workRecords = new InMemoryCollection();
    this.workScreenshots = new InMemoryCollection();
  }
}
