// Penyimpanan data sederhana berbasis file JSON.
// Semua operasi dijalankan sinkron di satu proses Node.js, sehingga
// pengecekan "kursi masih kosong" dan penyimpanan pesanan terjadi secara
// atomik: dua pembeli tidak mungkin mendapatkan kursi yang sama.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class Store {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.file = path.join(dataDir, 'bookings.json');
    fs.mkdirSync(dataDir, { recursive: true });
    this.data = this._load();
  }

  _load() {
    if (!fs.existsSync(this.file)) return { bookings: [] };
    const raw = fs.readFileSync(this.file, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.bookings)) parsed.bookings = [];
    return parsed;
  }

  _save() {
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  // Kursi yang sedang terisi (pesanan yang tidak dibatalkan).
  bookedSeats() {
    const seats = new Set();
    for (const b of this.data.bookings) {
      if (b.status === 'cancelled') continue;
      for (const s of b.seats) seats.add(s);
    }
    return seats;
  }

  _newCode() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code;
    do {
      const bytes = crypto.randomBytes(6);
      code = 'SG-' + Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
    } while (this.data.bookings.some((b) => b.code === code));
    return code;
  }

  // Membuat pesanan. Melempar error { status: 409, taken: [...] } bila ada
  // kursi yang sudah dipesan orang lain.
  createBooking({ name, phone, seats, pricePerSeat }) {
    const booked = this.bookedSeats();
    const taken = seats.filter((s) => booked.has(s));
    if (taken.length) {
      const err = new Error('Sebagian kursi sudah dipesan oleh pembeli lain.');
      err.status = 409;
      err.taken = taken;
      throw err;
    }
    const booking = {
      id: crypto.randomUUID(),
      code: this._newCode(),
      name,
      phone,
      seats,
      quantity: seats.length,
      pricePerSeat,
      total: pricePerSeat * seats.length,
      status: 'pending', // pending | paid | cancelled
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.data.bookings.push(booking);
    this._save();
    return booking;
  }

  findByCode(code) {
    return this.data.bookings.find((b) => b.code === code) || null;
  }

  findById(id) {
    return this.data.bookings.find((b) => b.id === id) || null;
  }

  all() {
    return [...this.data.bookings].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  updateStatus(id, status) {
    const b = this.findById(id);
    if (!b) return null;
    if (status !== 'cancelled' && b.status === 'cancelled') {
      // Mengaktifkan kembali pesanan yang dibatalkan: pastikan kursinya masih kosong.
      const booked = this.bookedSeats();
      const taken = b.seats.filter((s) => booked.has(s));
      if (taken.length) {
        const err = new Error(`Kursi ${taken.join(', ')} sudah dipesan oleh pembeli lain.`);
        err.status = 409;
        throw err;
      }
    }
    b.status = status;
    b.updatedAt = new Date().toISOString();
    this._save();
    return b;
  }

  // Rahasia untuk menandatangani token pembeli; disimpan agar tetap sama
  // setelah server dijalankan ulang.
  secret() {
    const file = path.join(this.dataDir, 'secret.key');
    if (!fs.existsSync(file)) {
      fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
    }
    return fs.readFileSync(file, 'utf8').trim();
  }
}

module.exports = Store;
