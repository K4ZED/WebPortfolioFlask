// Salinan scripts/fitur.py (versi 2) untuk browser. Harus menghasilkan angka yang sama persis;
// dicek oleh scripts/cek_fitur_js.py.
const JARI = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [0, 9, 10, 11, 12], [0, 13, 14, 15, 16], [0, 17, 18, 19, 20]];
const UJUNG = [4, 8, 12, 16, 20];
export const N_FITUR = 368;

const kurang = (a, b) => a.map((v, i) => v - b[i]);
const panjang = a => Math.hypot(...a);
const titik = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const silangVek = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nol = n => new Array(n).fill(0);

// lm, wl: hasil MediaPipe (landmarks dan worldLandmarks satu tangan); W, H: ukuran gambar dalam piksel
export function tanganDari(lm, wl, W, H) {
  return { p: lm.map(q => [q.x * W, q.y * H, q.z * W]), w: wl.map(q => [q.x, q.y, q.z]) };
}

// tangan diurutkan dari kiri ke kanan gambar, seperti saat ekstraksi data latih
export const urutkan = tangan => [...tangan].sort((a, b) =>
  Math.min(...a.p.map(q => q[0])) - Math.min(...b.p.map(q => q[0])));

const skala = p => Math.hypot(p[9][0] - p[0][0], p[9][1] - p[0][1]) + 1e-6;

function lokal(p, w) {
  const s = skala(p), sw = panjang(kurang(w[9], w[0])) + 1e-6, a = [], b = [];
  for (let i = 1; i < 21; i++) {
    for (let k = 0; k < 3; k++) a.push((p[i][k] - p[0][k]) / s);
    for (let k = 0; k < 3; k++) b.push((w[i][k] - w[0][k]) / sw);
  }
  return [...a, ...b];
}

function bentuk(w) {
  const sw = panjang(kurang(w[9], w[0])) + 1e-6, out = [];
  for (const j of JARI) for (let i = 0; i < 3; i++) {
    const u = kurang(w[j[i]], w[j[i + 1]]), v = kurang(w[j[i + 2]], w[j[i + 1]]);
    out.push(titik(u, v) / (panjang(u) * panjang(v) + 1e-9));
  }
  UJUNG.forEach((a, i) => UJUNG.slice(i + 1).forEach(b => out.push(panjang(kurang(w[a], w[b])) / sw)));
  for (let k = 5; k < 21; k++) out.push(panjang(kurang(w[4], w[k])) / sw);
  const n = silangVek(kurang(w[5], w[0]), kurang(w[17], w[0])), nn = panjang(n) + 1e-9;
  out.push(...n.map(v => v / nn), ...kurang(w[9], w[0]).map(v => v / sw));
  return out;
}

function silang(pa, pb) {
  const s = skala(pa), u = [(pa[9][0] - pa[0][0]) / s, (pa[9][1] - pa[0][1]) / s], v = [-u[1], u[0]];
  const rel = UJUNG.map(k => [(pb[k][0] - pa[0][0]) / s, (pb[k][1] - pa[0][1]) / s]);
  const dekat = UJUNG.map(k => Math.min(...pa.map(q => Math.hypot(q[0] - pb[k][0], q[1] - pb[k][1]))) / s);
  return [...rel.map(r => titik(r, u)), ...rel.map(r => titik(r, v)), ...dekat];
}

// tangan: daftar 1 atau 2 tangan yang sudah diurutkan
export function vektor(tangan) {
  const t = tangan.slice(0, 2), out = [];
  for (let j = 0; j < 2; j++) out.push(...(t[j] ? lokal(t[j].p, t[j].w) : nol(120)));
  if (t.length === 2) {
    const [p0, p1] = [t[0].p, t[1].p], s0 = skala(p0);
    out.push((p1[0][0] - p0[0][0]) / s0, (p1[0][1] - p0[0][1]) / s0, skala(p1) / s0, 1);
  } else out.push(...nol(4));
  for (let j = 0; j < 2; j++) out.push(...(t[j] ? bentuk(t[j].w) : nol(47)));
  if (t.length === 2) out.push(...silang(t[0].p, t[1].p), ...silang(t[1].p, t[0].p));
  else out.push(...nol(30));
  return out;
}
