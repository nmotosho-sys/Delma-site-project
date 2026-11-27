const stages = ['Confirmed', 'Cutting', 'Sewing', 'Quality check', 'Ready', 'Dispatched'];
const currencies = ['NGN', 'LKR', 'USD', 'GBP', 'EUR'];
const assets = globalThis.delmaAssets ?? {};

class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function field(value, max, label, optional = false) {
  const clean = typeof value === 'string' ? value.trim() : '';
  if ((!optional && !clean) || clean.length > max) throw new InputError('Check ' + label + '.');
  return clean;
}

function integer(value, min, max, label) {
  const number = Number(value);
  if (value === '' || value == null || !Number.isInteger(number) || number < min || number > max) {
    throw new InputError('Enter a valid ' + label + '.');
  }
  return number;
}

function money(value) {
  if (typeof value !== 'string' || !/^\d{1,8}(\.\d{1,2})?$/.test(value)) {
    throw new InputError('Enter a valid amount with up to two decimal places.');
  }
  const [whole, fraction = ''] = value.split('.');
  return integer(Number(whole) * 100 + Number(fraction.padEnd(2, '0')), 1, 9999999999, 'amount');
}

function json(body, status = 200) {
  return Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});
}

function canManage(request, env) {
  if (Object.hasOwn(env, 'STAFF_USER')) return Boolean(env.STAFF_USER);
  const identity = request.headers.get('oai-authenticated-user-id');
  const email = request.headers.get('oai-authenticated-user-email');
  return Boolean(identity && (!env.ADMIN_EMAIL || email?.toLowerCase() === env.ADMIN_EMAIL.trim().toLowerCase()));
}

async function getCatalog(db, managed) {
  const where = managed ? '' : ' WHERE visible=1';
  const {results} = await db.prepare('SELECT id,name,description,image,image_alt,visible,position,version FROM catalog' + where + ' ORDER BY position,name').all();
  return {items: results};
}

async function saveCatalog(db, data) {
  const name = field(data.name, 120, 'the garment name');
  const description = field(data.description, 600, 'the description');
  const image = field(data.image, 1200, 'the image URL', true);
  const alt = field(data.image_alt, 180, 'the image description', !image);
  const position = integer(data.position, 0, 10000, 'display order');
  const visible = integer(data.visible, 0, 1, 'visibility');
  if (image && !/^\/[a-z0-9-]+\.jpg$/i.test(image)) {
    let url;
    try { url = new URL(image); } catch { throw new InputError('Enter an HTTPS image URL.'); }
    if (url.protocol !== 'https:' || url.username || url.password) throw new InputError('Enter an HTTPS image URL.');
  }
  const values = [name, description, image, alt, visible, position];
  const result = data.id
    ? await db.prepare('UPDATE OR IGNORE catalog SET name=?,description=?,image=?,image_alt=?,visible=?,position=?,version=version+1 WHERE id=? AND version=?')
      .bind(...values, field(data.id, 60, 'the catalog item'), integer(data.version, 0, 1000000000, 'record version')).run()
    : await db.prepare('INSERT OR IGNORE INTO catalog (id,name,description,image,image_alt,visible,position) VALUES (?,?,?,?,?,?,?)')
      .bind(crypto.randomUUID(), ...values).run();
  if (!result.meta.changes) throw new InputError('This name is already in use or the item changed. Refresh and try again.', 409);
}

async function createQuote(db, data) {
  const customer = field(data.customer, 120, 'the name');
  const email = field(data.email, 160, 'the email');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new InputError('Enter a valid email.');
  const category = field(data.category, 120, 'the garment type');
  const quantity = integer(data.quantity, 1, 1000000, 'quantity');
  const due = field(data.due, 10, 'the target date', true);
  if (due) {
    const date = new Date(due + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== due) {
      throw new InputError('Enter a valid target date.');
    }
  }
  const notes = field(data.notes, 2500, 'the specifications', true);
  const id = 'DF-' + crypto.randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
  const created = await db.prepare(`INSERT INTO orders (id, customer, email, category, quantity, due, notes)
    SELECT ?, ?, ?, name, ?, ?, ? FROM catalog WHERE visible=1 AND name=?`)
    .bind(id, customer, email, quantity, due, notes, category).run();
  if (!created.meta.changes) throw new InputError('Choose an available garment type.');
  return {id};
}

async function dashboard(db) {
  const orders = db.prepare(`SELECT o.*, COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.order_id = o.id), 0) AS paid
    FROM orders o ORDER BY o.created_at DESC, o.id DESC`);
  const stock = db.prepare('SELECT * FROM stock ORDER BY name');
  const payments = db.prepare(`SELECT p.*, o.currency FROM payments p JOIN orders o ON o.id = p.order_id
    ORDER BY p.created_at DESC, p.id DESC`);
  const events = db.prepare('SELECT * FROM production_events ORDER BY created_at DESC, rowid DESC');
  const results = await db.batch([orders, stock, payments, events]);
  return Object.fromEntries(['orders', 'stock', 'payments', 'events'].map((key, index) => [key, results[index].results]));
}

async function change(db, data) {
  if (data.action === 'stock') {
    const sku = field(data.sku, 60, 'the SKU').toUpperCase();
    const name = field(data.name, 120, 'the material name');
    const unit = field(data.unit, 30, 'the unit');
    const quantity = integer(data.quantity, 0, 100000000, 'stock quantity');
    const reorder = integer(data.reorder, 0, 100000000, 'reorder level');
    const result = data.id
      ? await db.prepare('UPDATE OR IGNORE stock SET sku=?, name=?, unit=?, quantity=?, reorder=?, version=version+1 WHERE id=? AND version=?')
        .bind(sku, name, unit, quantity, reorder, field(data.id, 50, 'the material'), integer(data.version, 0, 1000000000, 'record version')).run()
      : await db.prepare('INSERT OR IGNORE INTO stock (id, sku, name, unit, quantity, reorder) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), sku, name, unit, quantity, reorder).run();
    if (!result.meta.changes) throw new InputError('This SKU already exists or the record changed. Refresh and try again.', 409);
    return;
  }
  const id = field(data.id, 50, 'the order');
  let result;
  switch (data.action) {
    case 'confirm':
      if (!currencies.includes(data.currency)) throw new InputError('Choose a currency.');
      result = await db.prepare("UPDATE orders SET stage='Confirmed', total=?, currency=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND stage='Quote requested'")
        .bind(money(data.total), data.currency, id).run();
      break;
    case 'advance': {
      const current = stages.indexOf(data.stage);
      if (current < 0 || current === stages.length - 1) throw new InputError('This stage cannot advance.');
      result = await db.prepare('UPDATE orders SET stage=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND stage=?')
        .bind(stages[current + 1], id, data.stage).run();
      break;
    }
    case 'payment': {
      const amount = money(data.amount);
      const reference = field(data.reference, 120, 'the payment reference');
      result = await db.prepare(`INSERT OR IGNORE INTO payments (id, order_id, amount, reference)
        SELECT ?, o.id, ?, ? FROM orders o WHERE o.id=? AND o.total - COALESCE(
          (SELECT SUM(p.amount) FROM payments p WHERE p.order_id=o.id), 0) >= ?`)
        .bind(crypto.randomUUID(), amount, reference, id, amount).run();
      if (!result.meta.changes) throw new InputError('Check the remaining balance and use a unique payment reference.', 409);
      break;
    }
    default:
      throw new InputError('Unknown action.');
  }
  if (!result.meta.changes) throw new InputError('The order changed. Refresh and try again.', 409);
}

function respondWithAsset(request, asset) {
  const headers = new Headers({
    'Content-Type': asset.type,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin'
  });
  const size = Math.floor(asset.bytes.replace(/=+$/, '').length * 3 / 4);
  headers.set('Content-Length', String(size));
  const isVideo = asset.type === 'video/mp4';
  if (isVideo) headers.set('Accept-Ranges', 'bytes');
  if (request.method === 'HEAD') return new Response(null, {headers});

  const range = isVideo && /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') ?? '');
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
    if (start >= size || end < start) {
      headers.set('Content-Range', 'bytes */' + size);
      headers.set('Content-Length', '0');
      return new Response(null, {status: 416, headers});
    }
    const firstGroup = Math.floor(start / 3);
    const lastGroup = Math.ceil((end + 1) / 3);
    const offset = start - firstGroup * 3;
    const chunk = atob(asset.bytes.slice(firstGroup * 4, lastGroup * 4)).slice(offset, offset + end - start + 1);
    headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
    headers.set('Content-Length', String(chunk.length));
    return new Response(Uint8Array.from(chunk, char => char.charCodeAt(0)), {status: 206, headers});
  }

  return new Response(Uint8Array.from(atob(asset.bytes), char => char.charCodeAt(0)), {headers});
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) {
      const route = url.pathname === '/' || url.pathname === '/staff' ? '/index.html' : url.pathname;
      const asset = Object.hasOwn(assets, route) ? assets[route] : null;
      if (!asset) return new Response('Page not found', {status: 404});
      return respondWithAsset(request, asset);
    }
    try {
      if (url.pathname === '/api/catalog' && request.method === 'GET') return json(await getCatalog(env.DB, false));
      if (url.pathname !== '/api/quote' && !canManage(request, env)) {
        return json({error: 'Staff access is required.'}, 403);
      }
      if (url.pathname === '/api/catalog-manage') {
        if (Object.hasOwn(env, 'STAFF_USER') && env.STAFF_USER?.role !== 'admin') return json({error: 'Administrator access is required.'}, 403);
        if (request.method === 'GET') return json(await getCatalog(env.DB, true));
      }
      if (url.pathname === '/api/dashboard' && request.method === 'GET') {
        return json(await dashboard(env.DB));
      }
      if (request.method !== 'POST' || !['/api/quote', '/api/action', '/api/catalog-manage'].includes(url.pathname)) {
        return json({error: 'Endpoint not found.'}, 404);
      }
      const origin = request.headers.get('Origin');
      if (origin && origin !== url.origin) return json({error: 'Invalid request origin.'}, 403);
      if (!request.headers.get('Content-Type')?.startsWith('application/json')) return json({error: 'JSON is required.'}, 415);
      const raw = await request.text();
      if (raw.length > 12000) return json({error: 'Request is too large.'}, 413);
      let data;
      try { data = JSON.parse(raw); } catch { throw new InputError('Invalid form data.'); }
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new InputError('Invalid form data.');
      if (url.pathname === '/api/quote') return json(await createQuote(env.DB, data), 201);
      if (url.pathname === '/api/catalog-manage') await saveCatalog(env.DB, data);
      else await change(env.DB, data);
      return json({saved: true});
    } catch (error) {
      if (error instanceof InputError) return json({error: error.message}, error.status);
      console.error('Delma request failed', error);
      return json({error: 'The factory service is temporarily unavailable. Please try again.'}, 503);
    }
  }
};
