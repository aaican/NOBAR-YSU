const path = require('path');
const crypto = require('crypto');
const express = require('express');

const EVENT = require('./event');
const { ROWS, COLUMNS, TOTAL_SEATS, isValidSeat, compareSeats } = require('./seats');
const Store = require('./store');

const BUYER_TOKEN_TTL_MS = 6 * 60 * 60 * 1000; // 6 jam
const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 jam
const ADMIN_COOKIE = 'ysu_admin';
const LOGIN_MAX_FAILS = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

// ---------- util ----------
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// Normalisasi nomor WhatsApp Indonesia ke format 62xxxxxxxxxx.
function normalizePhone(input) {
  if (typeof input !== 'string') return null;
  let digits = input.replace(/[\s\-().]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (!/^\d+$/.test(digits)) return null;
  if (digits.startsWith('0')) digits = '62' + digits.slice(1);
  else if (digits.startsWith('8')) digits = '62' + digits;
  if (!/^628\d{7,12}$/.test(digits)) return null;
  return digits;
}

function cleanName(input) {
  if (typeof input !== 'string') return null;
  const name = input.replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 80) return null;
  if (/[<>]/.test(name)) return null;
  return name;
}

function maskPhone(phone) {
  if (!phone || phone.length < 7) return phone;
  return phone.slice(0, 4) + '*'.repeat(phone.length - 7) + phone.slice(-3);
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@]/.test(s)) s = "'" + s; // cegah formula injection di Excel
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function publicBooking(b) {
  return {
    code: b.code,
    name: b.name,
    phone: maskPhone(b.phone),
    seats: b.seats,
    quantity: b.quantity,
    pricePerSeat: b.pricePerSeat,
    total: b.total,
    status: b.status,
    createdAt: b.createdAt,
  };
}

function createApp(options = {}) {
  const dataDir = options.dataDir || process.env.DATA_DIR || path.join(__dirname, '..', 'data');
  const adminUser = options.adminUser || process.env.ADMIN_USERNAME || 'ysu70';
  const adminPass = options.adminPass || process.env.ADMIN_PASSWORD || 'Bulungan70';
  const secureCookie = options.secureCookie ?? process.env.NODE_ENV === 'production';

  const store = new Store(dataDir);
  const secret = store.secret();
  const adminSessions = new Map(); // token -> expiresAt
  const loginFails = new Map(); // ip -> { count, first }

  // ---------- token pembeli (HMAC, tanpa state) ----------
  function signBuyer(buyer) {
    const payload = Buffer.from(JSON.stringify({ ...buyer, iat: Date.now() })).toString('base64url');
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    return `${payload}.${sig}`;
  }

  function verifyBuyer(token) {
    if (typeof token !== 'string' || !token.includes('.')) return null;
    const [payload, sig] = token.split('.');
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    if (!safeEqual(sig, expected)) return null;
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (Date.now() - data.iat > BUYER_TOKEN_TTL_MS) return null;
      return data;
    } catch {
      return null;
    }
  }

  function requireBuyer(req, res, next) {
    const auth = req.get('authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
    const buyer = verifyBuyer(token);
    if (!buyer) {
      return res.status(401).json({ error: 'Sesi pemesanan habis. Silakan isi nama dan nomor WhatsApp kembali.' });
    }
    req.buyer = buyer;
    next();
  }

  // ---------- sesi admin ----------
  function adminToken(req) {
    const token = parseCookies(req.get('cookie'))[ADMIN_COOKIE];
    if (!token) return null;
    const exp = adminSessions.get(token);
    if (!exp) return null;
    if (exp < Date.now()) {
      adminSessions.delete(token);
      return null;
    }
    return token;
  }

  function requireAdminApi(req, res, next) {
    if (!adminToken(req)) return res.status(401).json({ error: 'Silakan login sebagai admin.' });
    next();
  }

  function setAdminCookie(res, token, maxAgeMs) {
    const parts = [
      `${ADMIN_COOKIE}=${token}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Strict',
      `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
    ];
    if (secureCookie) parts.push('Secure');
    res.setHeader('Set-Cookie', parts.join('; '));
  }

  // ---------- app ----------
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', options.trustProxy ?? false);
  app.use(express.json({ limit: '20kb' }));
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  const pub = path.join(__dirname, '..', 'public');
  const views = path.join(__dirname, '..', 'views');

  // ===== API publik =====
  app.get('/api/event', (req, res) => {
    res.json({ event: EVENT, layout: { rows: ROWS, columns: COLUMNS, total: TOTAL_SEATS } });
  });

  app.get('/api/seats', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const booked = [...store.bookedSeats()].sort(compareSeats);
    res.json({ booked, total: TOTAL_SEATS, available: TOTAL_SEATS - booked.length });
  });

  app.post('/api/register', (req, res) => {
    const name = cleanName(req.body?.name);
    const phone = normalizePhone(req.body?.phone);
    if (!name) return res.status(400).json({ error: 'Nama wajib diisi (2-80 karakter).' });
    if (!phone) {
      return res.status(400).json({ error: 'Nomor WhatsApp tidak valid. Contoh: 0812 3456 7890' });
    }
    const buyer = { name, phone };
    res.json({ token: signBuyer(buyer), buyer });
  });

  app.post('/api/bookings', requireBuyer, (req, res) => {
    const raw = req.body?.seats;
    if (!Array.isArray(raw) || raw.length === 0) {
      return res.status(400).json({ error: 'Pilih minimal satu kursi.' });
    }
    const seats = [...new Set(raw)];
    if (seats.length > EVENT.maxSeatsPerBooking) {
      return res
        .status(400)
        .json({ error: `Maksimal ${EVENT.maxSeatsPerBooking} kursi dalam satu pemesanan.` });
    }
    const invalid = seats.filter((s) => !isValidSeat(s));
    if (invalid.length) return res.status(400).json({ error: `Kursi tidak dikenal: ${invalid.join(', ')}` });

    try {
      const booking = store.createBooking({
        name: req.buyer.name,
        phone: req.buyer.phone,
        seats: seats.sort(compareSeats),
        pricePerSeat: EVENT.price,
      });
      res.status(201).json({ booking: publicBooking(booking) });
    } catch (err) {
      if (err.status === 409) return res.status(409).json({ error: err.message, taken: err.taken });
      throw err;
    }
  });

  app.get('/api/bookings/:code', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const b = store.findByCode(String(req.params.code).toUpperCase());
    if (!b) return res.status(404).json({ error: 'Kode pemesanan tidak ditemukan.' });
    res.json({ booking: publicBooking(b) });
  });

  // ===== Admin =====
  app.post('/api/admin/login', (req, res) => {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const rec = loginFails.get(ip);
    if (rec && now - rec.first < LOGIN_WINDOW_MS && rec.count >= LOGIN_MAX_FAILS) {
      return res.status(429).json({ error: 'Terlalu banyak percobaan login. Coba lagi 15 menit lagi.' });
    }
    const { username, password } = req.body || {};
    const ok = safeEqual(username ?? '', adminUser) & safeEqual(password ?? '', adminPass);
    if (!ok) {
      if (!rec || now - rec.first >= LOGIN_WINDOW_MS) loginFails.set(ip, { count: 1, first: now });
      else rec.count++;
      return res.status(401).json({ error: 'Username atau password salah.' });
    }
    loginFails.delete(ip);
    const token = crypto.randomBytes(32).toString('hex');
    adminSessions.set(token, now + ADMIN_SESSION_TTL_MS);
    setAdminCookie(res, token, ADMIN_SESSION_TTL_MS);
    res.json({ ok: true });
  });

  app.post('/api/admin/logout', (req, res) => {
    const token = adminToken(req);
    if (token) adminSessions.delete(token);
    setAdminCookie(res, '', 0);
    res.json({ ok: true });
  });

  app.get('/api/admin/bookings', requireAdminApi, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const bookings = store.all();
    const active = bookings.filter((b) => b.status !== 'cancelled');
    const paid = active.filter((b) => b.status === 'paid');
    const seatsSold = active.reduce((n, b) => n + b.quantity, 0);
    res.json({
      bookings,
      bookedSeats: [...store.bookedSeats()].sort(compareSeats),
      stats: {
        totalBookings: active.length,
        cancelledBookings: bookings.length - active.length,
        seatsSold,
        seatsAvailable: TOTAL_SEATS - seatsSold,
        totalSeats: TOTAL_SEATS,
        revenueExpected: active.reduce((n, b) => n + b.total, 0),
        revenuePaid: paid.reduce((n, b) => n + b.total, 0),
        paidBookings: paid.length,
        pendingBookings: active.length - paid.length,
      },
    });
  });

  app.patch('/api/admin/bookings/:id', requireAdminApi, (req, res) => {
    const status = req.body?.status;
    if (!['pending', 'paid', 'cancelled'].includes(status)) {
      return res.status(400).json({ error: 'Status tidak valid.' });
    }
    try {
      const b = store.updateStatus(req.params.id, status);
      if (!b) return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
      res.json({ booking: b });
    } catch (err) {
      if (err.status === 409) return res.status(409).json({ error: err.message });
      throw err;
    }
  });

  app.get('/api/admin/bookings.csv', requireAdminApi, (req, res) => {
    const header = ['Kode', 'Nama', 'WhatsApp', 'Kursi', 'Jumlah', 'Total (Rp)', 'Status', 'Waktu Pesan'];
    const rows = store
      .all()
      .map((b) => [b.code, b.name, b.phone, b.seats.join(' '), b.quantity, b.total, b.status, b.createdAt]);
    const csv = '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="laporan-pemesanan-nobar-sun-gazer.csv"');
    res.send(csv);
  });

  // ===== Halaman =====
  app.get('/admin', (req, res) => {
    if (!adminToken(req)) return res.redirect('/admin/login');
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(views, 'admin.html'));
  });

  app.get('/admin/login', (req, res) => {
    if (adminToken(req)) return res.redirect('/admin');
    res.sendFile(path.join(views, 'admin-login.html'));
  });

  app.get('/kursi', (req, res) => res.sendFile(path.join(pub, 'kursi.html')));
  app.get('/sukses', (req, res) => res.sendFile(path.join(pub, 'sukses.html')));

  app.use(express.static(pub, { extensions: ['html'] }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Tidak ditemukan.' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Data tidak valid.' });
    console.error(err);
    res.status(500).json({ error: 'Terjadi kesalahan pada server.' });
  });

  app.locals.store = store;
  return app;
}

module.exports = { createApp, normalizePhone, cleanName };
