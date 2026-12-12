import { readFileSync } from 'node:fs'
import { open } from './ops-db.mjs'

// Operator commands. Targets local SQLite by default, or Turso when TURSO_DATABASE_URL is set.
//   reports [--all]            open reports (all with --all)
//   block ALIAS [REASON...]    disable a link, record the reason, close its open reports as actioned
//   unblock ALIAS              re-enable a link
//   dismiss ALIAS              close open reports for a link without blocking
//   log [ALIAS]                recent moderation actions
//   import-denied-hosts FILE   add reviewed domains
const [action, value, ...rest] = process.argv.slice(2)
const db = await open()
const record = (run, act, alias, detail) => run('INSERT INTO moderation_log(at,action,alias,detail) VALUES(?,?,?,?)', [Date.now(), act, alias ?? null, detail ?? null])
try {
  console.log('Target:', db.target)
  await db.run('SELECT 1 FROM moderation_log LIMIT 1').catch(() => { throw Error('This database needs migrating first: run npm run db:migrate.') })
  const alias = value?.normalize('NFC')
  if (action === 'reports') {
    const all = value === '--all'
    console.table((await db.run(`SELECT rowid AS id,alias,status,reason,datetime(created/1000,'unixepoch') AS received FROM reports ${all ? '' : "WHERE status='open'"} ORDER BY created DESC LIMIT 100`)).rows)
  } else if (action === 'block') {
    if (!alias) throw Error('Supply a link alias.')
    const reason = rest.join(' ').slice(0, 300) || null
    const now = Date.now()
    const result = await db.run('UPDATE links SET blocked=1,blocked_reason=?,blocked_at=? WHERE alias=? AND removed=0', [reason, now, alias])
    if (result.changes) await db.transaction(run => {
      run("UPDATE reports SET status='actioned',resolved_at=? WHERE alias=? AND status='open'", [now, alias])
      record(run, 'block', alias, reason)
    })
    console.log(result.changes ? 'Link blocked.' : 'Alias not found.')
  } else if (action === 'unblock') {
    if (!alias) throw Error('Supply a link alias.')
    const result = await db.run('UPDATE links SET blocked=0,blocked_reason=NULL,blocked_at=NULL WHERE alias=? AND removed=0', [alias])
    if (result.changes) await db.transaction(run => record(run, 'unblock', alias))
    console.log(result.changes ? 'Link unblocked.' : 'Alias not found.')
  } else if (action === 'dismiss') {
    if (!alias) throw Error('Supply a link alias.')
    const now = Date.now()
    const result = await db.run("UPDATE reports SET status='dismissed',resolved_at=? WHERE alias=? AND status='open'", [now, alias])
    if (result.changes) await db.transaction(run => record(run, 'dismiss', alias, result.changes + ' report(s)'))
    console.log(result.changes ? `Dismissed ${result.changes} report(s).` : 'No open reports for that alias.')
  } else if (action === 'log') {
    console.table((await db.run(`SELECT id,datetime(at/1000,'unixepoch') AS at,action,alias,detail FROM moderation_log ${alias ? 'WHERE alias=?' : ''} ORDER BY id DESC LIMIT 100`, alias ? [alias] : [])).rows)
  } else if (action === 'import-denied-hosts') {
    if (!value) throw Error('Supply a file of domains.')
    const hosts = readFileSync(value, 'utf8').split(/\r?\n/).map(line => line.trim().toLowerCase()).filter(line => line && !line.startsWith('#'))
    if (hosts.some(host => !/^(?:[a-z0-9-]+\.)+[a-z0-9-]+$/.test(host))) throw Error('Supply one domain per line.')
    await db.transaction(run => { for (const host of hosts) run('INSERT OR IGNORE INTO denied_hosts(host) VALUES(?)', [host]); record(run, 'import-denied-hosts', null, hosts.length + ' domain(s)') })
    console.log('Reviewed domains imported.')
  } else {
    throw Error('Use reports [--all], block ALIAS [REASON], unblock ALIAS, dismiss ALIAS, log [ALIAS] or import-denied-hosts FILE.')
  }
} finally { await db.close() }
