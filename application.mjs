import {openDatabase} from './database.mjs';
import {staffAuth} from './staff.mjs';

const authRoutes = new Set(['/api/session', '/api/login', '/api/logout', '/api/password', '/api/staff', '/api/staff-status']);

export async function createApplication(origin) {
  if (process.env.DELMA_PREBUILT !== '1') await import('./build.mjs');
  const {default: worker} = await import('./dist/server/index.js');
  const sqlite = openDatabase();
  const auth = staffAuth(sqlite, {secure: origin.startsWith('https://')});
  const DB = {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      const execute = args => ({
        all: () => ({results: statement.all(...args)}),
        run: () => ({meta: {changes: statement.run(...args).changes}})
      });
      return {...execute([]), bind: (...args) => execute(args)};
    },
    batch(statements) {
      return statements.map(statement => statement.all());
    }
  };

  return {
    close: () => sqlite.close(),
    async fetch(request, ip) {
      try {
        const url = new URL(request.url);
        if (url.pathname === '/healthz' && request.method === 'GET') {
          sqlite.prepare('SELECT 1').get();
          return Response.json({ok: true});
        }
        if (authRoutes.has(url.pathname)) return await auth.handle(request, ip);
        if (request.method === 'POST' && request.headers.get('origin') !== origin) {
          return Response.json({error: 'Invalid request origin.'}, {status: 403});
        }
        return await worker.fetch(request, {DB, STAFF_USER: auth.userFor(request)});
      } catch (error) {
        console.error('Delma request failed', error.message);
        return Response.json({error: 'Service unavailable.'}, {status: 503});
      }
    }
  };
}

