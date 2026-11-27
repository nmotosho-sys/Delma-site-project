import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';

const dir = await mkdtemp(join(tmpdir(), 'delma-smoke-'));
const origin = 'http://127.0.0.1:44731';
const env = {...process.env, DELMA_DB_PATH: join(dir, 'db.sqlite'), DELMA_PREBUILT: '0'};
const password = 'Local Smoke Pass 42';
let app;

async function api(path, {body, cookie, status = 200, headers = {}} = {}) {
  const request = new Request(origin + '/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {...(body === undefined ? {} : {Origin: origin, 'Content-Type':'application/json'}), ...(cookie ? {Cookie: cookie} : {}), ...headers},
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const response = await app.fetch(request, '127.0.0.1');
  const data = await response.json();
  assert.equal(response.status, status, path + ': ' + JSON.stringify(data));
  return {data, cookie: response.headers.get('set-cookie')?.split(';')[0]};
}

async function start() {
  process.env.DELMA_DB_PATH = env.DELMA_DB_PATH;
  const {createApplication} = await import('../application.mjs');
  app = await createApplication(origin);
  assert.equal((await app.fetch(new Request(origin + '/healthz'))).status, 200);
}

function stop() {
  app?.close();
  app = null;
}

try {
  const legacy = new DatabaseSync(env.DELMA_DB_PATH);
  legacy.exec(await readFile('drizzle/0000_delma.sql', 'utf8'));
  legacy.prepare("INSERT INTO orders (id,customer,email,category,quantity,due,notes) VALUES ('OLD','Existing customer','old@example.invalid','Custom apparel',7,'','')").run();
  legacy.close();
  const bootstrap = spawnSync(process.execPath, ['create-admin.mjs', 'admin@example.invalid', 'Admin'], {env, input: password, encoding: 'utf8'});
  assert.equal(bootstrap.status, 0, bootstrap.stderr);
  await start();
  assert.match(await (await app.fetch(new Request(origin + '/'))).text(), /Delma Garment Factory/);
  assert.match(await (await app.fetch(new Request(origin + '/staff'))).text(), /id="login"/);
  await api('dashboard', {status:403, headers:{'oai-authenticated-user-id':'fake'}});
  const {cookie: admin} = await api('login', {body:{email:'admin@example.invalid',password}});
  assert.match(admin, /^delma_session=[0-9a-f]{64}$/);
  assert.equal((await api('session', {cookie:admin})).data.user.role, 'admin');
  const details = {name:'Operator',email:'operator@example.invalid',role:'staff',password};
  await api('staff', {cookie:admin,body:details,status:201});
  const {cookie: operator} = await api('login', {body:details});
  await api('staff', {cookie:operator,status:403});
  const {data:{items: initialCatalog}} = await api('catalog');
  assert.equal(initialCatalog[0].name, 'Nigerian native wear');
  await api('catalog-manage', {cookie:operator,status:403});
  const garment = {name:'Ankara dress',description:'Custom Ankara dress for group orders.',position:15,visible:1};
  await api('catalog-manage', {cookie:admin,body:garment});
  const {data:{items: editedCatalog}} = await api('catalog');
  const added = editedCatalog.find(item => item.name === garment.name);
  assert.ok(added);
  await api('quote', {body:{customer:'Native wear buyer',email:'native@example.invalid',category:garment.name,quantity:30},status:201});
  await api('catalog-manage', {cookie:admin,body:{...added,visible:0}});
  await api('catalog-manage', {cookie:admin,body:added,status:409});
  assert.ok(!(await api('catalog')).data.items.some(item => item.id === added.id));
  await api('quote', {body:{customer:'Native wear buyer',email:'native@example.invalid',category:garment.name,quantity:30},status:400});
  const {data:{id}} = await api('quote', {body:{customer:'Bulk buyer',email:'buyer@example.invalid',category:'Custom apparel',quantity:250,notes:'Sizes S–XL'},status:201});
  const change = (body, status=200) => api('action', {cookie:operator,body,status});
  await change({id, action:'confirm',total:'1000.00',currency:'LKR'});
  await change({id, action:'confirm',total:'1000.00',currency:'LKR'},409);
  for (const stage of ['Confirmed','Cutting','Sewing','Quality check','Ready']) await change({id, action:'advance',stage});
  await change({action:'stock',sku:'FAB-001',name:'Cotton',unit:'metres',quantity:200,reorder:25});
  await change({id,action:'payment',amount:'400.00',reference:'Deposit'});
  await change({id,action:'payment',amount:'400.00',reference:'Deposit'},409);
  await change({id,action:'payment',amount:'600.01',reference:'Overpay'},409);
  await change({id,action:'payment',amount:'600.00',reference:'Balance'});
  const {data:{staff}} = await api('staff', {cookie:admin});
  const operatorId = staff.find(account => account.email === details.email).id;
  await api('staff-status', {cookie:admin,body:{id:operatorId,active:false},headers:{Origin:'https://another.example'},status:403});
  await api('staff-status', {cookie:admin,body:{id:operatorId,active:false}});
  await api('dashboard', {cookie:operator,status:403});
  await api('login', {body:details,status:401});
  await api('staff-status', {cookie:admin,body:{id:operatorId,active:true}});
  const {cookie: restored} = await api('login', {body:details});
  await api('password', {cookie:restored,body:{current:password,password:'New Local Smoke Pass 42'}});
  await api('dashboard', {cookie:restored,status:403});
  await api('login', {body:details,status:401});
  const {cookie: updated} = await api('login', {body:{...details,password:'New Local Smoke Pass 42'}});
  await api('logout', {cookie:updated,body:{}});
  await api('dashboard', {cookie:updated,status:403});
  stop();
  await start();
  const {data} = await api('dashboard', {cookie:admin});
  assert.equal(data.orders.find(order=>order.id==='OLD').quantity, 7);
  const order = data.orders.find(order=>order.id===id);
  assert.equal(order.stage, 'Dispatched');
  assert.equal(order.paid, 100000);
  assert.equal(data.events.filter(event=>event.order_id===id).length, 6);
  assert.equal(data.stock[0].quantity, 200);
  console.log('Passed catalog management, staff access, bulk order, production, inventory, payments, legacy migration, and restart checks.');
} finally {
  stop();
  await rm(dir, {recursive:true,force:true});
}
