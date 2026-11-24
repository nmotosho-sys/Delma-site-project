import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {Readable} from 'node:stream';
await import('./build.mjs');
const {default: worker} = await import('./dist/server/index.js');
const sqlite = new DatabaseSync(process.env.DELMA_DB_PATH || 'delma.sqlite');
sqlite.exec('PRAGMA foreign_keys = ON');
if (!sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='orders'").get()) {
  sqlite.exec('BEGIN');
  try {
    sqlite.exec(readFileSync('drizzle/0000_delma.sql', 'utf8'));
    sqlite.exec('COMMIT');
  } catch (error) {
    sqlite.exec('ROLLBACK');
    throw error;
  }
}
const DB = {
  prepare(sql) {
    const statement = sqlite.prepare(sql);
    const execute = (args) => ({
      all: () => ({results: statement.all(...args)}),
      run: () => ({meta: {changes: statement.run(...args).changes}})
    });
    return {...execute([]), bind: (...args) => execute(args)};
  },
  batch(statements) {
    return statements.map(statement => statement.all());
  }
};
const port = Number(process.env.DELMA_PORT || 4173);
const base = 'http://127.0.0.1:' + port;
createServer(async (req, res) => {
  try {
    const body = req.method === 'POST' ? Readable.toWeb(req) : undefined;
    const request = new Request(new URL(req.url, base), {method: req.method, headers: req.headers, body, duplex: 'half'});
    const response = await worker.fetch(request, {DB, LOCAL_STAFF: true});
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error(error);
    res.writeHead(500).end();
  }
}).listen(port, '127.0.0.1', () => console.log('Delma local preview: ' + base));

