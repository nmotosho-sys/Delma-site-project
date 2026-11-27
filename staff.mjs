import {createHash, randomBytes, randomUUID, scrypt, timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';

const derive = promisify(scrypt);
const lifetime = 12 * 60 * 60;
const hashToken = token => createHash('sha256').update(token).digest('hex');
const normalize = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const passwordOk = value => typeof value === 'string' && value.length >= 12 && value.length <= 128;
const cookie = (token, age, secure) => 'delma_session=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + age + (secure ? '; Secure' : '');
const result = (body, status = 200, headers = {}) => Response.json(body, {status, headers: {...headers, 'Cache-Control': 'no-store'}});
const fail = (error, status = 400) => result({error}, status);

async function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + (await derive(password, salt, 64)).toString('hex');
}

async function matches(password, saved) {
  if (!passwordOk(password)) return false;
  const digest = await passwordHash(password, saved.slice(0, 32));
  return timingSafeEqual(Buffer.from(digest), Buffer.from(saved));
}

export async function addStaff(db, data) {
  const email = normalize(data.email);
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160 || !name || name.length > 100 ||
      !['admin', 'staff'].includes(data.role) || !passwordOk(data.password)) {
    return 'Enter a name, email, role and password with 12 to 128 characters.';
  }
  const hash = await passwordHash(data.password);
  const {changes} = db.prepare('INSERT OR IGNORE INTO staff (id,email,name,password_hash,role) VALUES (?,?,?,?,?)')
    .run(randomUUID(), email, name, hash, data.role);
  return changes ? null : 'An account already uses this email.';
}

export function staffAuth(db, {secure}) {
  const attempts = new Map();
  const invalidHash = '0'.repeat(32) + ':' + '0'.repeat(128);

  function tokenFor(request) {
    return request.headers.get('cookie')?.match(/(?:^|;\s*)delma_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  }

  function userFor(request) {
    const token = tokenFor(request);
    if (!token) return null;
    return db.prepare(`SELECT staff.id, staff.name, staff.email, staff.role FROM staff_sessions
      JOIN staff ON staff.id=staff_sessions.staff_id
      WHERE token_hash=? AND expires_at>? AND staff.active=1`).get(hashToken(token), Date.now());
  }

  async function handle(request, ip) {
    const path = new URL(request.url).pathname;
    const user = userFor(request);
    if (path === '/api/session' && request.method === 'GET') return result({user: user || null});
    if (path === '/api/staff' && request.method === 'GET') {
      if (user?.role !== 'admin') return fail('Administrator access is required.', 403);
      return result({staff: db.prepare('SELECT id,name,email,role,active FROM staff ORDER BY name,email').all()});
    }
    if (request.method !== 'POST') return fail('Endpoint not found.', 404);
    if (request.headers.get('origin') !== new URL(request.url).origin) return fail('Invalid request origin.', 403);
    if (!request.headers.get('content-type')?.startsWith('application/json')) return fail('JSON is required.', 415);
    let data;
    try { data = await request.json(); } catch { return fail('Invalid form data.'); }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('Invalid form data.');
    if (path === '/api/login') {
      const now = Date.now();
      const email = normalize(data.email).slice(0, 160);
      for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key);
      const keys = ['ip:' + ip, 'email:' + email];
      if (attempts.size >= 4096 || keys.some(key => (attempts.get(key)?.count ?? 0) >= 10)) return fail('Too many attempts. Try again in 15 minutes.', 429);
      for (const key of keys) {
        const entry = attempts.get(key) ?? {count: 0, until: now + 900000};
        entry.count += 1;
        attempts.set(key, entry);
      }
      const account = db.prepare('SELECT id,password_hash,active FROM staff WHERE email=?').get(email);
      const valid = await matches(data.password, account?.password_hash ?? invalidHash);
      if (!valid || !account?.active || !db.prepare('SELECT 1 FROM staff WHERE id=? AND active=1 AND password_hash=?').get(account.id, account.password_hash)) {
        return fail('Email or password is incorrect.', 401);
      }
      attempts.delete('email:' + email);
      const ipEntry = attempts.get('ip:' + ip);
      if (ipEntry) ipEntry.count -= 1;
      const token = randomBytes(32).toString('hex');
      db.prepare('DELETE FROM staff_sessions WHERE expires_at<=? OR token_hash=?').run(now, hashToken(tokenFor(request) || ''));
      db.prepare('INSERT INTO staff_sessions VALUES (?,?,?)').run(hashToken(token), account.id, now + lifetime * 1000);
      return result({signedIn: true}, 200, {'Set-Cookie': cookie(token, lifetime, secure)});
    }
    if (path === '/api/logout') {
      const token = tokenFor(request);
      if (token) db.prepare('DELETE FROM staff_sessions WHERE token_hash=?').run(hashToken(token));
      return result({signedOut: true}, 200, {'Set-Cookie': cookie('', 0, secure)});
    }
    if (!user) return fail('Staff access is required.', 403);
    if (path === '/api/password') {
      if (!passwordOk(data.password)) return fail('Use a password with 12 to 128 characters.');
      const saved = db.prepare('SELECT password_hash FROM staff WHERE id=?').get(user.id).password_hash;
      if (!await matches(data.current, saved)) return fail('Current password is incorrect.', 403);
      const hash = await passwordHash(data.password);
      const updated = db.prepare('UPDATE staff SET password_hash=? WHERE id=? AND active=1 AND password_hash=?').run(hash, user.id, saved);
      if (!updated.changes) return fail('Account changed. Sign in again.', 409);
      db.prepare('DELETE FROM staff_sessions WHERE staff_id=?').run(user.id);
      return result({saved: true}, 200, {'Set-Cookie': cookie('', 0, secure)});
    }
    if (user.role !== 'admin') return fail('Administrator access is required.', 403);
    if (path === '/api/staff') {
      const error = await addStaff(db, data);
      return error ? fail(error) : result({saved: true}, 201);
    }
    if (path === '/api/staff-status') {
      if (typeof data.id !== 'string' || data.id === user.id || typeof data.active !== 'boolean') return fail('Select another staff account.');
      const updated = db.prepare('UPDATE staff SET active=? WHERE id=?').run(Number(data.active), data.id);
      if (!updated.changes) return fail('Staff account was not found.', 404);
      if (!data.active) db.prepare('DELETE FROM staff_sessions WHERE staff_id=?').run(data.id);
      return result({saved: true});
    }
    return fail('Endpoint not found.', 404);
  }

  return {userFor, handle};
}

