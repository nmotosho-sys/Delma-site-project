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
  if (!response.ok) throw new Error(data.error);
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
for (const link of document.querySelectorAll('[data-category]')) {
  link.addEventListener('click', () => { quote.elements.category.value = link.dataset.category; });
}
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
    (tab === 'Inventory' ? action('Add material', 'stock', '') : '') + '</div>' + content;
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
    case 'confirm':
      title = 'Confirm order';
      fields = '<p class="wide muted">Confirm ' + escape(order.id) + ' after the customer has approved the quote.</p>' +
        input('Agreed order total', 'total', 'inputmode="decimal" placeholder="0.00"') +
        '<label>Currency<select name="currency"><option>LKR</option><option>USD</option><option>GBP</option><option>EUR</option></select></label>';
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
  await api('action', {...pending, ...fields});
  editor.close();
  const message = pick('#staff-message');
  try {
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
  const message = pick('#staff-message');
  refresh().then(() => {
    pick('#workspace').hidden = false;
    message.textContent = '';
  }).catch(error => {
    message.classList.add('error');
    message.textContent = error.message;
  });
  pick('.tabs').addEventListener('click', event => {
    if (!event.target.dataset.tab) return;
    tab = event.target.dataset.tab;
    render();
  });
  records.addEventListener('click', event => {
    const button = event.target.closest('[data-action]');
    if (button) edit(button.dataset.action, button.dataset.id);
  });
}
