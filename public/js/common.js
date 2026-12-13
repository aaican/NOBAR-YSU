// Fungsi bersama untuk semua halaman.
const BUYER_KEY = 'nobar_buyer';

function rupiah(n) {
  return 'Rp ' + Number(n || 0).toLocaleString('id-ID');
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function formatPhone(p) {
  if (!p) return '';
  const local = p.startsWith('62') ? '0' + p.slice(2) : p;
  return local.replace(/(\d{4})(?=\d)/g, '$1 ').trim();
}

function formatDateTime(iso) {
  return new Date(iso).toLocaleString('id-ID', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

async function api(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  let data = null;
  try { data = await res.json(); } catch { /* bukan JSON */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || 'Terjadi kesalahan. Coba lagi.');
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function getBuyer() {
  try { return JSON.parse(sessionStorage.getItem(BUYER_KEY)); } catch { return null; }
}
function setBuyer(v) { sessionStorage.setItem(BUYER_KEY, JSON.stringify(v)); }
function clearBuyer() { sessionStorage.removeItem(BUYER_KEY); }

function toast(msg, ms = 3500) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

// Menggambar denah kursi sesuai gambar denah studio.
// opts: { booked:Set, selected:Set, interactive:bool, onToggle(seatId, btn) }
function renderSeatMap(container, layout, opts = {}) {
  const booked = opts.booked || new Set();
  const selected = opts.selected || new Set();
  const cols = layout.columns;

  const map = document.createElement('div');
  map.className = 'seatmap';
  map.innerHTML = '<div class="screen-bar">SCREEN</div><div class="stage-bar">STAGE</div>';

  const grid = document.createElement('div');
  grid.className = 'seat-grid';
  grid.setAttribute('role', 'grid');
  grid.setAttribute('aria-label', 'Denah kursi studio');

  // Baris atas: penanda pintu masuk/keluar
  const blankL = document.createElement('div');
  blankL.className = 'row-label empty';
  grid.appendChild(blankL);
  const inout = document.createElement('div');
  inout.className = 'inout';
  inout.textContent = 'IN/OUT';
  grid.appendChild(inout);
  for (let c = 2; c <= cols; c++) grid.appendChild(Object.assign(document.createElement('div'), { className: 'gap-cell' }));
  const blankR = document.createElement('div');
  blankR.className = 'row-label empty';
  grid.appendChild(blankR);

  for (const r of layout.rows) {
    const lblL = document.createElement('div');
    lblL.className = 'row-label';
    lblL.textContent = r.row;
    grid.appendChild(lblL);

    for (let c = 1; c <= cols; c++) {
      if (c < r.from || c > r.to) {
        grid.appendChild(Object.assign(document.createElement('div'), { className: 'gap-cell' }));
        continue;
      }
      const id = r.row + c;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seat';
      btn.textContent = c;
      btn.dataset.seat = id;
      btn.title = 'Kursi ' + id;
      btn.setAttribute('aria-label', 'Kursi ' + id);
      if (booked.has(id)) {
        btn.classList.add('booked');
        btn.disabled = true;
        btn.title = 'Kursi ' + id + ' sudah dipesan';
        if (opts.highlightBooked) btn.classList.add('highlight');
      } else if (selected.has(id)) {
        btn.classList.add('selected');
        btn.setAttribute('aria-pressed', 'true');
      } else {
        btn.setAttribute('aria-pressed', 'false');
      }
      if (!opts.interactive) {
        btn.tabIndex = -1;
        btn.style.cursor = 'default';
      } else {
        btn.addEventListener('click', () => opts.onToggle && opts.onToggle(id, btn));
      }
      grid.appendChild(btn);
    }

    const lblR = document.createElement('div');
    lblR.className = 'row-label';
    lblR.textContent = r.row;
    grid.appendChild(lblR);
  }

  // Baris bawah (seperti pada denah): label kosong + blok sudut kanan
  grid.appendChild(Object.assign(document.createElement('div'), { className: 'row-label empty' }));
  for (let c = 1; c <= cols; c++) {
    grid.appendChild(Object.assign(document.createElement('div'), { className: c === cols ? 'corner-block' : 'gap-cell' }));
  }
  grid.appendChild(Object.assign(document.createElement('div'), { className: 'row-label empty' }));

  map.appendChild(grid);
  container.innerHTML = '';
  container.appendChild(map);
}
