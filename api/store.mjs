import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export function createStore(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS inspections (
      id TEXT PRIMARY KEY,
      session TEXT NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS inspection_sessions ON inspections(session);
    CREATE TABLE IF NOT EXISTS reservations (
      id TEXT PRIMARY KEY,
      session TEXT NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS reservation_sessions ON reservations(session);
  `)
  function collection(table) {
    const insert = db.prepare(`INSERT INTO ${table}(id, session, payload) VALUES (?, ?, ?)`)
    const read = db.prepare(`SELECT payload FROM ${table} WHERE id = ?`)
    const search = db.prepare(`SELECT payload FROM ${table} WHERE session = ? ORDER BY rowid DESC LIMIT 24`)
    const update = db.prepare(`UPDATE ${table} SET payload = ? WHERE id = ?`)
    const decode = (row) => row ? JSON.parse(row.payload) : null
    return {
      insert(entry) {
        insert.run(entry.id, entry.session, JSON.stringify(entry))
        return entry
      },
      list(session) {
        return search.all(session).map(decode)
      },
      patch(id, fields) {
        const record = decode(read.get(id))
        if (!record) return null
        const next = { ...record, ...fields, updatedAt: new Date().toISOString() }
        update.run(JSON.stringify(next), id)
        return next
      },
    }
  }
  return { inspections: collection('inspections'), reservations: collection('reservations'), close: () => db.close() }
}
