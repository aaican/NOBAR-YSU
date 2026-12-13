const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp, normalizePhone } = require('../src/app');

let server;
let base;
let dataDir;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nobar-test-'));
  const app = createApp({ dataDir, secureCookie: false });
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function req(p, { method = 'GET', body, token, cookie } = {}) {
  const headers = {};
  if (body) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  if (cookie) headers.cookie = cookie;
  const res = await fetch(base + p, { method, headers, body: body && JSON.stringify(body), redirect: 'manual' });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* */ }
  return { status: res.status, json, text, headers: res.headers };
}

async function register(name = 'Budi', phone = '0812 3456 7890') {
  const r = await req('/api/register', { method: 'POST', body: { name, phone } });
  assert.strictEqual(r.status, 200);
  return r.json.token;
}

test('normalisasi nomor WhatsApp', () => {
  assert.strictEqual(normalizePhone('0812-3456-7890'), '6281234567890');
  assert.strictEqual(normalizePhone('+62 812 3456 7890'), '6281234567890');
  assert.strictEqual(normalizePhone('812345678'), '62812345678');
  assert.strictEqual(normalizePhone('12345'), null);
  assert.strictEqual(normalizePhone('abc'), null);
});

test('denah memiliki 138 kursi', async () => {
  const r = await req('/api/event');
  assert.strictEqual(r.json.layout.total, 138);
  assert.strictEqual(r.json.event.price, 100000);
});

test('registrasi menolak data tidak valid', async () => {
  assert.strictEqual((await req('/api/register', { method: 'POST', body: { name: '', phone: '0812345678' } })).status, 400);
  assert.strictEqual((await req('/api/register', { method: 'POST', body: { name: 'Ani', phone: '123' } })).status, 400);
});

test('pemesanan butuh token pembeli', async () => {
  const r = await req('/api/bookings', { method: 'POST', body: { seats: ['A1'] } });
  assert.strictEqual(r.status, 401);
});

test('kursi yang sudah dipesan tidak bisa dipesan lagi', async () => {
  const t1 = await register('Budi', '081234567890');
  const t2 = await register('Siti', '081298765432');

  const ok = await req('/api/bookings', { method: 'POST', token: t1, body: { seats: ['C5', 'C6'] } });
  assert.strictEqual(ok.status, 201);
  assert.strictEqual(ok.json.booking.total, 200000);
  assert.deepStrictEqual(ok.json.booking.seats, ['C5', 'C6']);
  assert.match(ok.json.booking.code, /^SG-/);

  const seats = await req('/api/seats');
  assert.ok(seats.json.booked.includes('C5'));

  const clash = await req('/api/bookings', { method: 'POST', token: t2, body: { seats: ['C6', 'C7'] } });
  assert.strictEqual(clash.status, 409);
  assert.deepStrictEqual(clash.json.taken, ['C6']);

  const lookup = await req('/api/bookings/' + ok.json.booking.code);
  assert.strictEqual(lookup.status, 200);
  assert.ok(!lookup.json.booking.phone.includes('34567'), 'nomor tersamar');
});

test('kursi tidak valid & batas jumlah kursi ditolak', async () => {
  const t = await register();
  assert.strictEqual((await req('/api/bookings', { method: 'POST', token: t, body: { seats: ['J1'] } })).status, 400);
  assert.strictEqual((await req('/api/bookings', { method: 'POST', token: t, body: { seats: ['Z9'] } })).status, 400);
  const many = ['B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', 'B10', 'B11', 'B12', 'B13'];
  assert.strictEqual((await req('/api/bookings', { method: 'POST', token: t, body: { seats: many } })).status, 400);
});

test('admin: login, laporan, ubah status, CSV', async () => {
  assert.strictEqual((await req('/api/admin/bookings')).status, 401);
  assert.strictEqual((await req('/admin')).status, 302);

  const bad = await req('/api/admin/login', { method: 'POST', body: { username: 'ysu70', password: 'salah' } });
  assert.strictEqual(bad.status, 401);

  const login = await req('/api/admin/login', { method: 'POST', body: { username: 'ysu70', password: 'Bulungan70' } });
  assert.strictEqual(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];

  assert.strictEqual((await req('/admin', { cookie })).status, 200);

  const list = await req('/api/admin/bookings', { cookie });
  assert.strictEqual(list.status, 200);
  const b = list.json.bookings.find((x) => x.seats.includes('C5'));
  assert.strictEqual(b.phone, '6281234567890');
  assert.strictEqual(list.json.stats.seatsSold, 2);

  const paid = await req('/api/admin/bookings/' + b.id, { method: 'PATCH', cookie, body: { status: 'paid' } });
  assert.strictEqual(paid.json.booking.status, 'paid');

  // membatalkan membuka kembali kursi
  await req('/api/admin/bookings/' + b.id, { method: 'PATCH', cookie, body: { status: 'cancelled' } });
  const seats = await req('/api/seats');
  assert.ok(!seats.json.booked.includes('C5'));

  const csv = await req('/api/admin/bookings.csv', { cookie });
  assert.strictEqual(csv.status, 200);
  assert.match(csv.text, /Kode,Nama,WhatsApp/);

  await req('/api/admin/logout', { method: 'POST', cookie });
  assert.strictEqual((await req('/api/admin/bookings', { cookie })).status, 401);
});
