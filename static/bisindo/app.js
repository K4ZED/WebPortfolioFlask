// Demo penerjemah abjad BISINDO: kamera -> MediaPipe -> fitur v2 (fitur.js) -> model ringan (model.js).
// Semua dihitung di browser; tidak ada yang dikirim ke server.
import { tanganDari, urutkan, vektor } from './fitur.js';
import { peluang } from './model.js';

const VISION = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0';
const RASIO_MIN = 0.45;   // sama dengan ekstraksi data latih: tangan kedua minimal 45% ukuran tangan utama
const JENDELA = 8;        // jumlah bingkai terakhir yang peluangnya dirata-rata
const AMBANG = 0.5;       // peluang rata-rata minimal agar huruf dianggap terbaca
const TAHAN_MS = 900;     // lama huruf harus stabil sebelum diketik
const GANTI_MS = 300;     // huruf lain yang stabil selama ini membuka kunci huruf yang baru diketik
const LEPAS_MS = 400;     // tangan hilang selama ini juga membuka kunci, untuk huruf ganda
const REKAM_N = 30;
const REKAM_JARAK_MS = 100;
const HURUF = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const SAMBUNGAN = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
const PESAN_KAMERA = {
  NotAllowedError: ['Izin kamera ditolak', 'Izinkan kamera untuk situs ini di pengaturan browser, lalu coba lagi.'],
  NotFoundError: ['Kamera tidak ditemukan', 'Pasang atau aktifkan kamera, lalu coba lagi.'],
  OverconstrainedError: ['Kamera tidak ditemukan', 'Pasang atau aktifkan kamera, lalu coba lagi.'],
  NotReadableError: ['Kamera sedang dipakai', 'Tutup aplikasi lain yang memakai kamera, lalu coba lagi.'],
};

const $ = id => document.getElementById(id);
const el = {
  panggung: document.querySelector('.panggung'), video: $('video'), kanvas: $('kanvas'),
  layar: $('layar'), layarJudul: $('layar-judul'), layarIsi: $('layar-isi'), kamera: $('tombol-kamera'),
  huruf: $('huruf'), tahan: document.querySelector('.tahan'), tahanIsi: $('tahan-isi'), petunjuk: $('petunjuk'),
  kandidat: $('kandidat'), teks: $('teks'), spasi: $('tombol-spasi'), hapus: $('tombol-hapus'),
  bersih: $('tombol-bersih'), salin: $('tombol-salin'), kabarSalin: $('kabar-salin'), matikan: $('tombol-matikan'),
  rekamHuruf: $('rekam-huruf'), rekamKode: $('rekam-kode'), rekam: $('tombol-rekam'), rekamStatus: $('rekam-status'),
  rekamRingkas: $('rekam-ringkas'), unduh: $('tombol-unduh'), buang: $('tombol-buang'),
};
const ctx = el.kanvas.getContext('2d');
const AKSEN = getComputedStyle(document.documentElement).getPropertyValue('--aksen').trim();

let detektor = null, model = null, aliran = null, idLoop = 0, waktuVideo = -1, keadaan = 'diam';
let teks = '';
let riwayat = [], calon = null, sejak = 0, terkunci = null, tanpaTanganSejak = null;
const rekaman = [];
let rekamSisa = 0, rekamTerakhir = 0, nomorRekam = 0, pesanRekam = '', yakinBuang = 0;

const tulis = (node, s) => { if (node.textContent !== s) node.textContent = s; };

// ---------- layar kamera: diam, memuat, galat, jalan ----------
function tampilLayar(k, judul = '', isi = '', tombol = 'Nyalakan kamera') {
  keadaan = k;
  el.layar.dataset.keadaan = k;
  el.layar.hidden = k === 'jalan';
  tulis(el.layarJudul, judul);
  tulis(el.layarIsi, isi);
  tulis(el.kamera, tombol);
  el.kamera.disabled = k === 'memuat';
  el.matikan.hidden = k !== 'jalan';
  perbaruiRekam();
}

async function siapkanModel(langkah) {
  if (!detektor) {
    langkah('Memuat pengenal tangan (1 dari 3). Unduhan pertama bisa sampai 25 MB.');
    const { FilesetResolver, HandLandmarker } = await import(`${VISION}/vision_bundle.mjs`);
    const berkas = await FilesetResolver.forVisionTasks(`${VISION}/wasm`);
    // CPU, bukan GPU: data latih diekstrak dengan MediaPipe Python di CPU, jadi titiknya paling mirip
    detektor = await HandLandmarker.createFromOptions(berkas, {
      baseOptions: { modelAssetPath: 'hand_landmarker.task', delegate: 'CPU' },
      runningMode: 'VIDEO', numHands: 2,
      minHandDetectionConfidence: 0.4, minHandPresenceConfidence: 0.4, minTrackingConfidence: 0.4,
    });
  }
  if (!model) {
    langkah('Memuat model huruf (2 dari 3).');
    const r = await fetch('model.json');
    if (!r.ok) throw new Error(`model.json: HTTP ${r.status}`);
    model = await r.json();
  }
}

async function mulai() {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    tampilLayar('galat', 'Kamera tidak bisa dipakai di sini',
      'Browser hanya mengizinkan kamera lewat https atau localhost. Buka halaman ini dari alamat https.', 'Coba lagi');
    return;
  }
  try {
    await siapkanModel(isi => tampilLayar('memuat', 'Menyiapkan', isi));
  } catch (e) {
    console.error(e);
    tampilLayar('galat', 'Model gagal dimuat', 'Periksa koneksi internet, lalu coba lagi.', 'Coba lagi');
    el.kamera.focus();
    return;
  }
  try {
    tampilLayar('memuat', 'Menyiapkan', 'Meminta izin kamera (3 dari 3). Pilih Izinkan di browser.');
    aliran = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false,
    });
    el.video.srcObject = aliran;
    await el.video.play();
  } catch (e) {
    console.error(e);
    hentikanAliran();
    const [judul, isi] = PESAN_KAMERA[e.name] ?? ['Kamera gagal dinyalakan', 'Muat ulang halaman, lalu coba lagi.'];
    tampilLayar('galat', judul, isi, 'Coba lagi');
    el.kamera.focus();
    return;
  }
  aliran.getVideoTracks()[0]?.addEventListener('ended', () =>
    berhenti('galat', 'Kamera terputus', 'Sambungkan kamera lagi, lalu nyalakan ulang.', 'Coba lagi'));
  const W = el.video.videoWidth, H = el.video.videoHeight;
  el.kanvas.width = W;
  el.kanvas.height = H;
  el.panggung.style.aspectRatio = `${W} / ${H}`;
  aturUlangBacaan('Arahkan tangan ke kamera.');
  tampilLayar('jalan');
  el.matikan.focus({ preventScroll: true });
  idLoop = requestAnimationFrame(langkah);
}

function hentikanAliran() {
  aliran?.getTracks().forEach(t => t.stop());
  aliran = null;
  el.video.srcObject = null;
}

function berhenti(k, judul, isi, tombol) {
  cancelAnimationFrame(idLoop);
  hentikanAliran();
  ctx.clearRect(0, 0, el.kanvas.width, el.kanvas.height);
  if (rekamSisa > 0) pesanRekam = `Rekaman huruf ${el.rekamHuruf.value} berhenti karena kamera mati.`;
  rekamSisa = 0;
  aturUlangBacaan('Nyalakan kamera untuk mulai.');
  tampilLayar(k, judul, isi, tombol);
  el.kamera.focus({ preventScroll: true });
}

// ---------- tiap bingkai ----------
function langkah() {
  if (keadaan !== 'jalan') return;
  idLoop = requestAnimationFrame(langkah);
  if (el.video.readyState < 2 || el.video.currentTime === waktuVideo) return;
  waktuVideo = el.video.currentTime;
  const t = performance.now();
  try {
    olah(detektor.detectForVideo(el.video, t), t);
  } catch (e) {
    console.error(e);
    berhenti('galat', 'Pengenal tangan berhenti', 'Muat ulang halaman, lalu nyalakan kamera lagi.', 'Coba lagi');
  }
}

const ukuran = lm => {
  const xs = lm.map(q => q.x), ys = lm.map(q => q.y);
  return Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys);
};

// sama dengan pilih_pasangan di scripts/ekstrak_landmark_petak.py
function pilihPasangan(kand) {
  if (!kand.length) return [];
  const utama = kand.reduce((a, b) => (ukuran(b.lm) > ukuran(a.lm) ? b : a));
  const u0 = ukuran(utama.lm);
  const sisa = kand.filter(k => k !== utama && ukuran(k.lm) >= RASIO_MIN * u0
    && Math.hypot(k.lm[0].x - utama.lm[0].x, k.lm[0].y - utama.lm[0].y) < 4 * u0);
  return sisa.length ? [utama, sisa.reduce((a, b) => (ukuran(b.lm) > ukuran(a.lm) ? b : a))] : [utama];
}

function olah(hasil, t) {
  const W = el.video.videoWidth, H = el.video.videoHeight;
  const kand = hasil.landmarks.map((lm, i) => ({ lm, wl: hasil.worldLandmarks[i], sisi: hasil.handedness[i]?.[0] }));
  const pilihan = pilihPasangan(kand);
  gambar(kand, pilihan, W, H);
  if (!pilihan.length) {
    tanpaTangan(t);
    return;
  }
  tanpaTanganSejak = null;
  const tangan = urutkan(pilihan.map(k => ({ ...tanganDari(k.lm, k.wl, W, H), asal: k })));
  riwayat.push(peluang(model, vektor(tangan)));
  if (riwayat.length > JENDELA) riwayat.shift();
  const rata = riwayat[0].map((_, j) => riwayat.reduce((s, q) => s + q[j], 0) / riwayat.length);
  const urut = rata.map((v, j) => [model.kelas[j], v]).sort((a, b) => b[1] - a[1]);
  tampilkanKandidat(urut.slice(0, 3));
  putuskan(urut[0][0], urut[0][1], t);
  if (rekamSisa > 0 && t - rekamTerakhir >= REKAM_JARAK_MS) catat(tangan, kand.length, W, H, t);
}

function gambar(kand, pilihan, W, H) {
  ctx.clearRect(0, 0, W, H);
  ctx.lineWidth = Math.max(2, W / 240);
  const r = Math.max(2.5, W / 180);
  for (const k of kand) {
    const warna = pilihan.includes(k) ? AKSEN : 'rgba(243, 241, 234, 0.45)';
    ctx.strokeStyle = ctx.fillStyle = warna;
    ctx.beginPath();
    for (const [a, b] of SAMBUNGAN) {
      ctx.moveTo(k.lm[a].x * W, k.lm[a].y * H);
      ctx.lineTo(k.lm[b].x * W, k.lm[b].y * H);
    }
    ctx.stroke();
    for (const q of k.lm) {
      ctx.beginPath();
      ctx.arc(q.x * W, q.y * H, r, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
}

// ---------- huruf terbaca dan logika mengetik ----------
function setTahan(v, selesai) {
  el.tahanIsi.style.width = `${Math.round(v * 100)}%`;
  el.tahanIsi.classList.toggle('selesai', selesai);
  el.tahan.setAttribute('aria-valuenow', String(Math.round(v * 100)));
}

function aturUlangBacaan(petunjuk) {
  riwayat = [];
  calon = null;
  terkunci = null;
  tanpaTanganSejak = null;
  tulis(el.huruf, '?');
  el.huruf.classList.add('redup');
  setTahan(0, false);
  tulis(el.petunjuk, petunjuk);
  tampilkanKandidat([]);
}

function tanpaTangan(t) {
  tanpaTanganSejak ??= t;
  riwayat = [];
  calon = null;
  if (t - tanpaTanganSejak >= LEPAS_MS) terkunci = null;
  tulis(el.huruf, '?');
  el.huruf.classList.add('redup');
  setTahan(0, false);
  tulis(el.petunjuk, 'Belum ada tangan. Arahkan tangan ke kamera.');
  tampilkanKandidat([]);
}

function putuskan(huruf, yakin, t) {
  tulis(el.huruf, huruf);
  el.huruf.classList.toggle('redup', yakin < AMBANG);
  if (yakin < AMBANG) {
    calon = null;
    setTahan(0, false);
    tulis(el.petunjuk, 'Belum yakin. Tahan tangan lebih diam atau atur jarak ke kamera.');
    return;
  }
  if (huruf !== calon) {
    calon = huruf;
    sejak = t;
  }
  const lama = t - sejak;
  if (terkunci && huruf !== terkunci && lama >= GANTI_MS) terkunci = null;
  if (huruf === terkunci) {
    setTahan(1, true);
    tulis(el.petunjuk, 'Sudah diketik. Turunkan tangan sebentar untuk mengulang huruf ini.');
    return;
  }
  setTahan(Math.min(1, lama / TAHAN_MS), false);
  tulis(el.petunjuk, 'Tahan sampai garis penuh.');
  if (lama >= TAHAN_MS) {
    terkunci = huruf;
    ubahTeks(teks + huruf);
  }
}

function tampilkanKandidat(daftar) {
  if (!daftar.length) {
    if (!el.kandidat.querySelector('.kosong')) el.kandidat.innerHTML = '<li class="kosong">Belum ada tebakan.</li>';
    return;
  }
  if (el.kandidat.children.length !== 3 || el.kandidat.querySelector('.kosong')) {
    el.kandidat.innerHTML = '<li><span class="k-huruf"></span><span class="k-batang"><span></span></span><span class="k-angka"></span></li>'.repeat(3);
  }
  daftar.forEach(([h, v], i) => {
    const li = el.kandidat.children[i];
    tulis(li.children[0], h);
    li.children[1].firstChild.style.width = `${(v * 100).toFixed(1)}%`;
    tulis(li.children[2], `${Math.round(v * 100)}%`);
  });
}

// ---------- teks ----------
function ubahTeks(baru) {
  teks = baru;
  const kosong = teks.length === 0;
  el.teks.classList.toggle('kosong', kosong);
  tulis(el.teks, kosong ? 'Huruf yang ditahan akan muncul di sini.' : teks);
  el.hapus.disabled = el.bersih.disabled = el.salin.disabled = kosong;
  el.spasi.disabled = kosong || teks.endsWith(' ');
  // tombol yang sedang difokus bisa jadi nonaktif; pindahkan fokus ke kontrol terdekat yang masih aktif
  if (document.activeElement?.disabled) {
    const tujuan = [el.spasi, el.hapus, el.bersih, el.salin].find(b => !b.disabled)
      ?? (keadaan === 'jalan' ? el.matikan : el.kamera);
    tujuan.focus({ preventScroll: true });
  }
}

let waktuKabar = 0;
function kabar(s) {
  tulis(el.kabarSalin, s);
  clearTimeout(waktuKabar);
  waktuKabar = setTimeout(() => tulis(el.kabarSalin, ''), 3000);
}

el.spasi.addEventListener('click', () => ubahTeks(teks + ' '));
el.hapus.addEventListener('click', () => ubahTeks(teks.slice(0, -1)));
el.bersih.addEventListener('click', () => ubahTeks(''));
el.salin.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(teks);
    kabar('Teks tersalin.');
  } catch {
    kabar('Gagal menyalin. Pilih teks lalu salin manual.');
  }
});
el.kamera.addEventListener('click', mulai);
el.matikan.addEventListener('click', () =>
  berhenti('diam', 'Kamera mati', 'Nyalakan lagi kapan saja. Teks yang sudah diketik tetap ada.'));

// ---------- rekam data uji ----------
// kolom sama persis dengan data/fitur/landmark_v3_petak.csv, supaya bisa dibaca scripts/fitur.py
const KOLOM = ['file', 'label', 'nomor', 'grup', 'lebar', 'tinggi', 'n_kandidat', 'n_tangan'];
for (const t of ['t0', 't1']) {
  KOLOM.push(`${t}_sisi`, `${t}_skor`, `${t}_sumber`);
  for (let i = 0; i < 21; i++) for (const s of 'xyz') KOLOM.push(`${t}_${s}${i}`);
  for (let i = 0; i < 21; i++) for (const s of 'xyz') KOLOM.push(`${t}_w${s}${i}`);
}

const kodeOrang = () => el.rekamKode.value.replace(/[^A-Za-z0-9]/g, '') || 'kamera';

function catat(tangan, nKandidat, W, H, t) {
  rekamTerakhir = t;
  rekamSisa--;
  nomorRekam++;
  const huruf = el.rekamHuruf.value, kode = kodeOrang();
  const b = { file: `${huruf}_${nomorRekam}_${kode}`, label: huruf, nomor: nomorRekam, grup: kode,
    lebar: W, tinggi: H, n_kandidat: nKandidat, n_tangan: tangan.length };
  tangan.forEach(({ asal }, j) => {
    const k = `t${j}`;
    b[`${k}_sisi`] = asal.sisi?.categoryName ?? '';
    b[`${k}_skor`] = asal.sisi ? Math.round(asal.sisi.score * 1e4) / 1e4 : '';
    b[`${k}_sumber`] = 'kamera';
    asal.lm.forEach((q, i) => Object.assign(b, { [`${k}_x${i}`]: q.x, [`${k}_y${i}`]: q.y, [`${k}_z${i}`]: q.z }));
    asal.wl.forEach((q, i) => Object.assign(b, { [`${k}_wx${i}`]: q.x, [`${k}_wy${i}`]: q.y, [`${k}_wz${i}`]: q.z }));
  });
  rekaman.push(b);
  if (rekamSisa === 0) {
    const i = HURUF.indexOf(huruf), lanjut = HURUF[(i + 1) % HURUF.length];
    pesanRekam = `Huruf ${huruf} selesai, ${REKAM_N} bingkai. Lanjut ke ${lanjut}.`;
    el.rekamHuruf.value = lanjut;
  }
  perbaruiRekam();
}

function perbaruiRekam() {
  const jalan = keadaan === 'jalan', merekam = rekamSisa > 0;
  el.rekam.disabled = !jalan || merekam;
  el.rekamHuruf.disabled = merekam;
  el.unduh.disabled = el.buang.disabled = !rekaman.length || merekam;
  if (merekam) {
    tulis(el.rekamStatus, `Merekam ${el.rekamHuruf.value}: ${REKAM_N - rekamSisa} dari ${REKAM_N}. Bingkai tanpa tangan dilewati.`);
  } else if (!jalan) {
    tulis(el.rekamStatus, pesanRekam || 'Nyalakan kamera dulu untuk merekam.');
  } else {
    tulis(el.rekamStatus, pesanRekam || `Siap merekam huruf ${el.rekamHuruf.value}.`);
  }
  const hitung = {};
  rekaman.forEach(b => { hitung[b.label] = (hitung[b.label] ?? 0) + 1; });
  const isi = Object.entries(hitung).map(([h, n]) => `${h} ${n}`).join(', ');
  tulis(el.rekamRingkas, rekaman.length ? `${rekaman.length} bingkai tersimpan: ${isi}.` : 'Belum ada rekaman.');
}

HURUF.forEach(h => el.rekamHuruf.add(new Option(h, h)));
el.rekamHuruf.addEventListener('change', () => {
  pesanRekam = '';
  perbaruiRekam();
});
el.rekam.addEventListener('click', () => {
  pesanRekam = '';
  rekamSisa = REKAM_N;
  rekamTerakhir = 0;
  perbaruiRekam();
});
el.unduh.addEventListener('click', () => {
  const csv = [KOLOM.join(','), ...rekaman.map(b => KOLOM.map(k => b[k] ?? '').join(','))].join('\n') + '\n';
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const stempel = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const a = Object.assign(document.createElement('a'), { href: url, download: `rekaman_bisindo_${stempel}.csv` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  pesanRekam = `${rekaman.length} bingkai diunduh.`;
  perbaruiRekam();
});
// hapus perlu dua klik dalam 4 detik, tanpa dialog yang menghentikan halaman
el.buang.addEventListener('click', () => {
  if (Date.now() - yakinBuang > 4000) {
    yakinBuang = Date.now();
    tulis(el.buang, 'Klik lagi untuk menghapus');
    setTimeout(() => tulis(el.buang, 'Hapus rekaman'), 4000);
    return;
  }
  yakinBuang = 0;
  rekaman.length = 0;
  nomorRekam = 0;
  pesanRekam = 'Rekaman dihapus.';
  tulis(el.buang, 'Hapus rekaman');
  perbaruiRekam();
  (el.rekam.disabled ? el.rekamHuruf : el.rekam).focus();
});

ubahTeks('');
perbaruiRekam();
