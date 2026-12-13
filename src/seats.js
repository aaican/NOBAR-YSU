// Denah kursi sesuai gambar denah studio:
//  - Baris J s/d B : kursi nomor 3 - 17 (15 kursi per baris)
//  - Baris A       : kursi nomor 1 - 18 (18 kursi)
// Total 8 x 15 + 18 = 138 kursi.

const ROWS = [
  { row: 'J', from: 3, to: 17 },
  { row: 'H', from: 3, to: 17 },
  { row: 'G', from: 3, to: 17 },
  { row: 'F', from: 3, to: 17 },
  { row: 'E', from: 3, to: 17 },
  { row: 'D', from: 3, to: 17 },
  { row: 'C', from: 3, to: 17 },
  { row: 'B', from: 3, to: 17 },
  { row: 'A', from: 1, to: 18 },
];

const COLUMNS = 18; // jumlah kolom grid (1..18)

const ALL_SEATS = new Set();
for (const r of ROWS) {
  for (let n = r.from; n <= r.to; n++) ALL_SEATS.add(`${r.row}${n}`);
}

function isValidSeat(id) {
  return typeof id === 'string' && ALL_SEATS.has(id);
}

// Urutkan kursi: baris dari A ke J, lalu nomor kursi.
function compareSeats(a, b) {
  const ra = a[0];
  const rb = b[0];
  if (ra !== rb) return ra < rb ? -1 : 1;
  return Number(a.slice(1)) - Number(b.slice(1));
}

module.exports = {
  ROWS,
  COLUMNS,
  TOTAL_SEATS: ALL_SEATS.size,
  isValidSeat,
  compareSeats,
};
