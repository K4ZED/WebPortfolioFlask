// Menjalankan model hasil scripts/ekspor_web.py. Bobot lapisan disimpan baris demi baris (masuk x keluar).
function maju(m, x) {
  let h = x.map((v, i) => (v - m.mean[i]) / m.scale[i]);
  m.lapisan.forEach((l, k) => {
    const o = l.b.slice();
    for (let i = 0; i < l.masuk; i++) {
      const v = h[i];
      if (v === 0) continue;
      const baris = i * l.keluar;
      for (let j = 0; j < l.keluar; j++) o[j] += v * l.W[baris + j];
    }
    h = k < m.lapisan.length - 1 ? o.map(v => Math.max(0, v)) : o;
  });
  const maks = Math.max(...h), e = h.map(v => Math.exp(v - maks)), s = e.reduce((a, b) => a + b, 0);
  return e.map(v => v / s);
}

function peluangDari(m, x) {
  if (m.jenis === 'rata') {
    const semua = m.anggota.map(a => peluangDari(a, x));
    return semua[0].map((_, j) => semua.reduce((s, p) => s + p[j], 0) / semua.length);
  }
  return maju(m, x);
}

// mengembalikan peluang tiap huruf, urutannya sama dengan data.kelas
export const peluang = (data, x) => peluangDari(data.model, x);
