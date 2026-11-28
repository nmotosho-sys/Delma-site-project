const pick = selector => document.querySelector(selector);
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));
const stages = ['Confirmed', 'Cutting', 'Sewing', 'Quality check', 'Ready', 'Dispatched'];
const format = (amount, currency) => new Intl.NumberFormat(undefined, {style: 'currency', currency}).format(amount / 100);
const table = (headers, rows) => rows.length
  ? '<div class="table-wrap"><table><thead><tr>' + headers.map(item => '<th scope="col">' + item + '</th>').join('') +
    '</tr></thead><tbody>' + rows.map(row => '<tr>' + row.map(cell => '<td>' + cell + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>'
  : '<p class="muted">No records yet.</p>';
const badge = value => '<span class="pill">' + escape(value) + '</span>';
const action = (label, key, id) => '<button class="secondary" data-action="' + key + '" data-id="' + escape(id) + '">' + label + '</button>';

async function api(path, body) {
  const options = body ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {};
  const response = await fetch('/api/' + path, options);
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error('The factory service is unavailable. Check your connection and access.');
  }
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error), {status: response.status});
  return data;
}

function submit(form, handler) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const message = form.querySelector('.message');
    const button = form.querySelector('button[type="submit"], button:not([type])');
    message.textContent = '';
    message.classList.remove('error');
    button.disabled = true;
    try {
      await handler(Object.fromEntries(new FormData(form)), message);
    } catch (error) {
      message.textContent = error.message;
      message.classList.add('error');
    } finally {
      button.disabled = false;
    }
  });
}

const quote = pick('#quote-form');
const catalogCards = pick('#catalog-cards');
const catalogStatus = pick('#catalog-status');
catalogCards.addEventListener('click', event => {
  const link = event.target.closest('[data-category]');
  if (link) quote.elements.category.value = link.dataset.category;
});

async function loadStorefrontCatalog() {
  try {
    const {items} = await api('catalog');
    const select = quote.elements.category;
    select.replaceChildren(new Option('Select a category', ''), ...items.map(item => new Option(item.name, item.name)));
    catalogCards.innerHTML = items.map(item => {
      const photo = item.image
        ? '<img src="' + escape(item.image) + '" alt="' + escape(item.image_alt) + '" loading="lazy" referrerpolicy="no-referrer">'
        : '<div class="catalog-placeholder" aria-hidden="true"></div>';
      return '<article>' + photo + '<div><h3>' + escape(item.name) + '</h3><p>' + escape(item.description) +
        '</p><a href="#quote" data-category="' + escape(item.name) + '">Request a quote</a></div></article>';
    }).join('');
    catalogStatus.textContent = items.length ? '' : 'There are no garment options available right now.';
    quote.querySelector('button').disabled = !items.length;
  } catch {
    catalogStatus.textContent = 'Garment options are temporarily unavailable. Please reload to try again.';
  }
}

if (location.pathname !== '/staff') loadStorefrontCatalog();
submit(quote, async (fields, message) => {
  const {id} = await api('quote', fields);
  quote.reset();
  message.textContent = 'Quote request received. Your reference is ' + id + '.';
});

const editor = pick('#editor');
const editForm = editor.querySelector('form');
const records = pick('#records');
let state;
let tab = 'Orders';
let pending;

let currentUser;
let staffAccounts = [];
let catalogItems = [];

async function enterWorkspace() {
  const message = pick('#staff-message');
  try {
    let session;
    try {
      session = await api('session');
    } catch (error) {
      if (error.status !== 403 && error.status !== 404) throw error;
    }
    if (session && !session.user) {
      pick('#login').hidden = false;
      message.textContent = '';
      return;
    }
    currentUser = session?.user;
    pick('#account-bar').hidden = !currentUser;
    pick('[data-tab="Staff"]').hidden = currentUser?.role !== 'admin';
    pick('[data-tab="Catalog"]').hidden = Boolean(session && currentUser?.role !== 'admin');
    if (currentUser) pick('#identity').textContent = 'Signed in as ' + currentUser.name;
    await refresh();
    pick('#workspace').hidden = false;
    pick('#login').hidden = true;
    message.textContent = '';
  } catch (error) {
    message.classList.add('error');
    message.textContent = error.message;
  }
}


function render() {
  const {orders, stock, payments, events} = state;
  const active = orders.filter(order => order.total != null && order.stage !== 'Dispatched');
  const lowStock = stock.filter(item => item.quantity <= item.reorder);
  const metrics = [
    ['Quote requests', orders.filter(order => order.total == null).length],
    ['Active orders', active.length],
    ['Low stock items', lowStock.length],
    ['Open balances', orders.filter(order => order.total > order.paid).length]
  ];
  pick('#metrics').innerHTML = metrics.map(([label, value]) => '<article>' + label + '<strong>' + value + '</strong></article>').join('');
  for (const button of document.querySelectorAll('[data-tab]')) button.setAttribute('aria-pressed', button.dataset.tab === tab);
  let content;
  switch (tab) {
    case 'Orders':
      content = table(['Reference', 'Customer & brief', 'Quantity', 'Target date', 'Status', 'Order total', 'Manage'], orders.map(order => [
        escape(order.id),
        '<strong>' + escape(order.customer) + '</strong><br>' + escape(order.email) + '<br>' + escape(order.category) +
          (order.notes ? '<details><summary>Specifications</summary><div class="record-notes">' + escape(order.notes) + '</div></details>' : ''),
        order.quantity, escape(order.due || '—'), badge(order.stage), order.total == null ? '—' : format(order.total, order.currency),
        order.total == null ? action('Confirm order', 'confirm', order.id) : '—'
      ]));
      break;
    case 'Production':
      content = table(['Order', 'Garment', 'Quantity', 'Target date', 'Stage', 'Progress'], orders.filter(order => order.total != null).map(order => [
        escape(order.id), escape(order.category), order.quantity, escape(order.due || '—'), badge(order.stage),
        stages[stages.indexOf(order.stage) + 1] ? action('Move to ' + stages[stages.indexOf(order.stage) + 1], 'advance', order.id) : 'Complete'
      ])) + '<h3>Stage history</h3>' + table(['Order', 'Stage', 'Updated (UTC)'], events.map(event => [
        escape(event.order_id), badge(event.stage), escape(event.created_at)
      ]));
      break;
    case 'Inventory':
      content = table(['SKU', 'Material', 'On hand', 'Reorder level', 'Status', 'Manage'], stock.map(item => [
        escape(item.sku), escape(item.name), item.quantity + ' ' + escape(item.unit), item.reorder,
        badge(item.quantity <= item.reorder ? 'Low stock' : 'In stock'), action('Edit stock', 'stock', item.id)
      ]));
      break;
    case 'Catalog':
      content = table(['Garment', 'Description', 'Display order', 'Visibility', 'Manage'], catalogItems.map(item => [
        escape(item.name), escape(item.description), item.position, badge(item.visible ? 'Visible' : 'Hidden'),
        action('Edit garment', 'catalog-save', item.id)
      ]));
      break;
    case 'Staff':
      content = table(['Name', 'Email', 'Role', 'Account status', 'Manage'], staffAccounts.map(account => [
        escape(account.name), escape(account.email), badge(account.role), badge(account.active ? 'Active' : 'Disabled'),
        account.id === currentUser.id ? 'Current account' : action(account.active ? 'Disable' : 'Re-enable', 'staff-status', account.id)
      ]));
      break;
    case 'Payments':
      content = table(['Order', 'Customer', 'Order total', 'Received', 'Balance', 'Manage'], orders.filter(order => order.total != null).map(order => [
        escape(order.id), escape(order.customer), format(order.total, order.currency), format(order.paid, order.currency),
        format(order.total - order.paid, order.currency), order.total > order.paid ? action('Record payment', 'payment', order.id) : badge('Paid')
      ])) + '<h3>Payment history</h3>' + table(['Order', 'Amount', 'Reference', 'Recorded (UTC)'], payments.map(payment => [
        escape(payment.order_id), format(payment.amount, payment.currency), escape(payment.reference), escape(payment.created_at)
      ]));
      break;
  }
  records.innerHTML = '<div class="table-heading"><h2>' + tab + '</h2>' +
    (tab === 'Inventory' ? action('Add material', 'stock', '') : tab === 'Staff' ? action('Add staff', 'staff-new', '') : tab === 'Catalog' ? action('Add garment', 'catalog-save', '') : '') + '</div>' + content;
}

async function refresh() {
  state = await api('dashboard');
  render();
}

const input = (title, name, attributes = '') => '<label>' + title + '<input name="' + name + '" required ' + attributes + '></label>';
const value = data => ' value="' + escape(data) + '"';

function edit(key, id) {
  const order = state.orders.find(item => item.id === id);
  const material = state.stock.find(item => item.id === id);
  pending = {action: key, id};
  let title;
  let fields;
  switch (key) {
    case 'stock':
      title = material ? 'Edit material' : 'Add material';
      pending.version = material?.version;
      fields = input('SKU', 'sku', 'maxlength="60"' + value(material?.sku)) +
        input('Material', 'name', 'maxlength="120"' + value(material?.name)) +
        input('Unit', 'unit', 'maxlength="30" placeholder="e.g. metres"' + value(material?.unit)) +
        input('On hand', 'quantity', 'type="number" min="0" max="100000000"' + value(material?.quantity ?? 0)) +
        input('Reorder level', 'reorder', 'type="number" min="0" max="100000000"' + value(material?.reorder ?? 0));
      break;
    case 'catalog-save': {
      const item = catalogItems.find(entry => entry.id === id);
      title = item ? 'Edit garment' : 'Add garment';
      pending.version = item?.version;
      fields = input('Garment name', 'name', 'maxlength="120"' + value(item?.name)) +
        input('Display order', 'position', 'type="number" min="0" max="10000"' + value(item?.position ?? 50)) +
        '<label class="wide">Description<textarea name="description" maxlength="600" rows="3" required>' + escape(item?.description) + '</textarea></label>' +
        '<label class="wide">Image URL (optional)<input name="image" maxlength="1200" placeholder="https://..."' + value(item?.image) + '></label>' +
        '<label class="wide">Image description<input name="image_alt" maxlength="180"' + value(item?.image_alt) + '></label>' +
        '<label>Visibility<select name="visible"><option value="1">Visible</option><option value="0"' + (item?.visible === 0 ? ' selected' : '') + '>Hidden</option></select></label>';
      break;
    }
    case 'staff-new':
      title = 'Add staff account';
      fields = input('Full name', 'name', 'maxlength="100"') + input('Email', 'email', 'type="email" maxlength="160"') +
        '<label>Role<select name="role"><option value="staff">Staff</option><option value="admin">Administrator</option></select></label>' +
        input('Temporary password', 'password', 'type="password" minlength="12" maxlength="128" autocomplete="new-password"');
      break;
    case 'staff-status': {
      const account = staffAccounts.find(item => item.id === id);
      title = account.active ? 'Disable account' : 'Re-enable account';
      pending.active = !account.active;
      fields = '<p class="wide">' + title + ' for <strong>' + escape(account.name) + '</strong>?</p>';
      break;
    }
    case 'password':
      title = 'Change password';
      fields = input('Current password', 'current', 'type="password" maxlength="128" autocomplete="current-password"') +
        input('New password', 'password', 'type="password" minlength="12" maxlength="128" autocomplete="new-password"');
      break;
    case 'confirm':
      title = 'Confirm order';
      fields = '<p class="wide muted">Confirm ' + escape(order.id) + ' after the customer has approved the quote.</p>' +
        input('Agreed order total', 'total', 'inputmode="decimal" placeholder="0.00"') +
        '<label>Currency<select name="currency"><option>NGN</option><option>LKR</option><option>USD</option><option>GBP</option><option>EUR</option></select></label>';
      break;
    case 'advance':
      title = 'Update production';
      pending.stage = order.stage;
      fields = '<p class="wide">Move <strong>' + escape(order.id) + '</strong> from ' + escape(order.stage) +
        ' to <strong>' + escape(stages[stages.indexOf(order.stage) + 1]) + '</strong>?</p>';
      break;
    case 'payment':
      title = 'Record payment';
      fields = '<p class="wide muted">Remaining balance ' + format(order.total - order.paid, order.currency) + '</p>' +
        input('Received amount (' + order.currency + ')', 'amount', 'inputmode="decimal" placeholder="0.00"') +
        input('Payment reference', 'reference', 'maxlength="120"');
      break;
  }
  editor.querySelector('h2').textContent = title;
  editor.querySelector('.fields').innerHTML = fields;
  editor.querySelector('.message').textContent = '';
  editor.showModal();
}

editor.querySelector('[data-close]').addEventListener('click', () => editor.close());
submit(editForm, async fields => {
  const endpoints = {'staff-new': 'staff', 'staff-status': 'staff-status', password: 'password', 'catalog-save': 'catalog-manage'};
  await api(endpoints[pending.action] || 'action', {...pending, ...fields});
  if (pending.action === 'password') {
    location.reload();
    return;
  }
  editor.close();
  const message = pick('#staff-message');
  try {
    if (tab === 'Staff') staffAccounts = (await api('staff')).staff;
    if (tab === 'Catalog') catalogItems = (await api('catalog-manage')).items;
    await refresh();
    message.classList.remove('error');
    message.textContent = 'Changes saved.';
  } catch {
    message.classList.add('error');
    message.textContent = 'Changes saved. Reload to see the updated records.';
  }
});

if (location.pathname === '/staff') {
  document.title = 'Staff portal | Delma Garment Factory';
  pick('#storefront').hidden = true;
  pick('#staff').hidden = false;
  enterWorkspace();
  submit(pick('#login'), async fields => {
    await api('login', fields);
    pick('#login').reset();
    await enterWorkspace();
  });
  pick('#sign-out').addEventListener('click', async () => {
    try {
      await api('logout', {});
      location.reload();
    } catch (error) {
      pick('#staff-message').textContent = error.message;
    }
  });
  pick('#change-password').addEventListener('click', () => edit('password', ''));
  pick('.tabs').addEventListener('click', async event => {
    if (!event.target.dataset.tab) return;
    try {
      if (event.target.dataset.tab === 'Staff') staffAccounts = (await api('staff')).staff;
      if (event.target.dataset.tab === 'Catalog') catalogItems = (await api('catalog-manage')).items;
      tab = event.target.dataset.tab;
      render();
    } catch (error) {
      pick('#staff-message').textContent = error.message;
    }
  });

  records.addEventListener('click', event => {
    const button = event.target.closest('[data-action]');
    if (button) edit(button.dataset.action, button.dataset.id);
  });
}

const factoryBackground = pick('#factory-background');
if (factoryBackground?.dataset.src && location.pathname !== '/staff') {
  const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
  factoryBackground.defaultPlaybackRate = 0.5;
  const playBackground = async () => {
    factoryBackground.muted = true;
    factoryBackground.hidden = false;
    factoryBackground.src ||= factoryBackground.dataset.src;
    factoryBackground.playbackRate = factoryBackground.defaultPlaybackRate;
    try {
      await factoryBackground.play();
    } catch {
      factoryBackground.hidden = true;
    }
  };
  const stopBackground = () => {
    factoryBackground.pause();
    factoryBackground.hidden = true;
  };

  motionPreference.addEventListener?.('change', () => {
    if (motionPreference.matches) stopBackground();
    else void playBackground();
  });
  if (!motionPreference.matches) void playBackground();
}
