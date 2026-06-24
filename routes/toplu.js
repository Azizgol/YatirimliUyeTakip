const express = require('express');
const router = express.Router();
const multer = require('multer');
const XLSX = require('xlsx');
const { tablo, uuidv4, paraDegeri } = require('../db');
const { yoneticiGerekli } = require('../middleware/auth');

const sar = fn => (req, res) => fn(req, res).catch(e => { console.error('[toplu]', e); res.status(500).json({ hata: 'Sunucu hatası' }); });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

function al(row, anahtarlar) {
  for (const a of anahtarlar) if (row[a] !== undefined && row[a] !== '') return row[a];
  return '';
}
function tarihNormalize(deger) {
  if (deger instanceof Date && !isNaN(deger)) return deger.toISOString().split('T')[0];
  const s = String(deger).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return new Date().toISOString().split('T')[0];
}
const normMiktar = (m) => String(paraDegeri(m));
function dosyaOku(req) {
  const wb = XLSX.read(req.file.buffer, { type: 'buffer', cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws, { defval: '' });
}
function sablonGonder(res, ornek, kolonGenislik, sayfaAdi, dosyaAdi) {
  const ws = XLSX.utils.json_to_sheet(ornek);
  ws['!cols'] = kolonGenislik.map(wch => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sayfaAdi);
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Disposition', `attachment; filename="${dosyaAdi}"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
}

router.get('/uyeler/sablon', yoneticiGerekli, (req, res) => {
  const ornek = [
    { 'Ad Soyad': 'Mehmet Yılmaz', 'Kullanıcı Adı': 'mehmet123', 'Telefon': '905001112233', 'Yatırım Miktarı': '5000', 'Yatırım Tarihi': '2026-06-17', 'Temsilci': 'Ali Veli' },
    { 'Ad Soyad': 'Ayşe Kara', 'Kullanıcı Adı': 'ayse456', 'Telefon': '905004445566', 'Yatırım Miktarı': '10000', 'Yatırım Tarihi': '2026-06-17', 'Temsilci': 'Ali Veli' }
  ];
  sablonGonder(res, ornek, [18, 16, 15, 15, 15, 16], 'İlk Yatırım', 'ilk_yatirim_sablonu.xlsx');
});

router.post('/uyeler/ilk-yatirim-yukle', yoneticiGerekli, upload.single('dosya'), sar(async (req, res) => {
  if (!req.file) return res.status(400).json({ hata: 'Dosya yüklenmedi' });
  const k = req.session.kullanici;
  const sabitTemsilciId = (req.body.temsilci_id && req.body.temsilci_id !== '') ? req.body.temsilci_id : null;

  let rows;
  try { rows = dosyaOku(req); }
  catch (e) { return res.status(400).json({ hata: 'Dosya okunamadı. Geçerli bir Excel (.xlsx) veya CSV yükleyin.' }); }
  if (!rows.length) return res.status(400).json({ hata: 'Dosyada veri bulunamadı' });

  let temsilciHavuz = (await tablo('kullanicilar').nerede('rol', 'temsilci')).filter(t => t.aktif);
  if (k.rol === 'yonetici') temsilciHavuz = temsilciHavuz.filter(t => t.departman_id === k.departman_id);

  function temsilciBul(deger) {
    if (!deger) return null;
    const ara = String(deger).toLowerCase().trim();
    return temsilciHavuz.find(t => t.kullanici_adi.toLowerCase() === ara || t.ad.toLowerCase() === ara) ||
           temsilciHavuz.find(t => t.ad.toLowerCase().includes(ara));
  }

  const uyelerRef = await tablo('uyeler').hepsi();
  const globalSet = new Set();
  uyelerRef.forEach(u => { if (u.kullanici_adi) globalSet.add(u.kullanici_adi.toLowerCase()); });

  let eklenen = 0, atlanan = 0;
  const hatalar = [];
  const bugunISO = new Date().toISOString();
  const eklenecekUyeler = [], eklenecekYatirimlar = [], eklenecekIslemler = [];

  rows.forEach((row, i) => {
    const satirNo = i + 2;
    const ad = String(al(row, ['Ad Soyad', 'Ad', 'ad', 'AD SOYAD', 'Ad-Soyad'])).trim();
    const kullanici_adi = String(al(row, ['Kullanıcı Adı', 'Kullanici Adi', 'kullanici_adi', 'Kullanıcı', 'Username'])).trim();
    const telefon = String(al(row, ['Telefon', 'telefon', 'Tel', 'GSM'])).trim();
    const yatirim = String(al(row, ['Yatırım Miktarı', 'Yatirim Miktari', 'yatirim', 'Miktar', 'Tutar'])).trim();
    const tarihHam = al(row, ['Yatırım Tarihi', 'Yatirim Tarihi', 'tarih', 'Tarih']);
    const temsilciDeger = al(row, ['Temsilci', 'temsilci', 'Personel', 'personel']);

    if (!ad || !kullanici_adi) { atlanan++; hatalar.push(`Satır ${satirNo}: Ad Soyad veya Kullanıcı Adı eksik`); return; }

    const anahtar = kullanici_adi.toLowerCase();
    if (globalSet.has(anahtar)) {
      atlanan++; hatalar.push(`Satır ${satirNo}: "${kullanici_adi}" zaten kayıtlı — tekrar yatırım için "Tekrar Yatırım Yükle"yi kullanın`); return;
    }

    let temsilci = sabitTemsilciId ? temsilciHavuz.find(t => t.id === sabitTemsilciId) : temsilciBul(temsilciDeger);
    if (!temsilci) { atlanan++; hatalar.push(`Satır ${satirNo}: Temsilci bulunamadı (${temsilciDeger || 'boş'})`); return; }

    const tarih = tarihNormalize(tarihHam);
    const uyeId = uuidv4();
    eklenecekUyeler.push({
      id: uyeId, ad, kullanici_adi, telefon, yatirim_miktari: yatirim,
      son_yatirim_tarihi: tarih, son_iletisim_tarihi: null,
      not: '', arama_durumu: null, temsilci_id: temsilci.id, departman_id: temsilci.departman_id,
      riskli: false, riskli_tarihi: null, kaynak: 'excel', olusturma_tarihi: bugunISO
    });
    globalSet.add(anahtar);
    if (yatirim) eklenecekYatirimlar.push({ id: uuidv4(), uye_id: uyeId, miktar: yatirim, tarih, not: 'Excel — ilk yatırım', kullanici_id: temsilci.id, olusturma_tarihi: bugunISO });
    eklenecekIslemler.push({ id: uuidv4(), uye_id: uyeId, kullanici_id: k.id, islem: 'Excel ile eklendi (ilk yatırım)', tarih: bugunISO });
    eklenen++;
  });

  for (const u of eklenecekUyeler) await tablo('uyeler').ekle(u);
  for (const y of eklenecekYatirimlar) await tablo('yatirimlar').ekle(y);
  for (const it of eklenecekIslemler) await tablo('islemler').ekle(it);

  res.json({ basarili: true, eklenen, atlanan, toplam: rows.length, hatalar: hatalar.slice(0, 100) });
}));

router.get('/uyeler/tekrar-yatirim-sablon', yoneticiGerekli, (req, res) => {
  const ornek = [
    { 'Kullanıcı Adı': 'mehmet123', 'Yatırım Miktarı': '3000', 'Yatırım Tarihi': '2026-06-20' },
    { 'Kullanıcı Adı': 'ayse456', 'Yatırım Miktarı': '7500', 'Yatırım Tarihi': '2026-06-20' }
  ];
  sablonGonder(res, ornek, [16, 15, 15], 'Tekrar Yatırım', 'tekrar_yatirim_sablonu.xlsx');
});

router.post('/uyeler/tekrar-yatirim-yukle', yoneticiGerekli, upload.single('dosya'), sar(async (req, res) => {
  if (!req.file) return res.status(400).json({ hata: 'Dosya yüklenmedi' });
  const k = req.session.kullanici;

  let rows;
  try { rows = dosyaOku(req); }
  catch (e) { return res.status(400).json({ hata: 'Dosya okunamadı. Geçerli bir Excel (.xlsx) veya CSV yükleyin.' }); }
  if (!rows.length) return res.status(400).json({ hata: 'Dosyada veri bulunamadı' });

  const uyelerRef = await tablo('uyeler').hepsi();
  const yatirimlarRef = await tablo('yatirimlar').hepsi();

  const uyeIndex = new Map();
  const globalSet = new Set();
  uyelerRef.forEach(u => {
    if (!u.kullanici_adi) return;
    const key = u.kullanici_adi.toLowerCase();
    globalSet.add(key);
    const yonetilebilir = (k.rol === 'mudur') || (k.rol === 'yonetici' && u.departman_id === k.departman_id);
    if (yonetilebilir) uyeIndex.set(key, u);
  });

  const yatirimKeySet = new Set();
  yatirimlarRef.forEach(y => yatirimKeySet.add(`${y.uye_id}|${y.tarih}|${normMiktar(y.miktar)}`));

  let guncellenen = 0, degismeyen = 0, atlanan = 0;
  const hatalar = [];
  const bugunISO = new Date().toISOString();
  const guncellenecekUyeler = new Map();
  const eklenecekYatirimlar = [], eklenecekIslemler = [];

  rows.forEach((row, i) => {
    const satirNo = i + 2;
    const kullanici_adi = String(al(row, ['Kullanıcı Adı', 'Kullanici Adi', 'kullanici_adi', 'Kullanıcı', 'Username'])).trim();
    const yatirim = String(al(row, ['Yatırım Miktarı', 'Yatirim Miktari', 'yatirim', 'Miktar', 'Tutar'])).trim();
    const tarihHam = al(row, ['Yatırım Tarihi', 'Yatirim Tarihi', 'tarih', 'Tarih']);

    if (!kullanici_adi) { atlanan++; hatalar.push(`Satır ${satirNo}: Kullanıcı Adı eksik`); return; }
    if (!yatirim) { atlanan++; hatalar.push(`Satır ${satirNo}: Yatırım miktarı eksik`); return; }

    const anahtar = kullanici_adi.toLowerCase();
    const mevcut = uyeIndex.get(anahtar);
    if (!mevcut) {
      if (globalSet.has(anahtar)) hatalar.push(`Satır ${satirNo}: "${kullanici_adi}" başka bir departmana ait`);
      else hatalar.push(`Satır ${satirNo}: "${kullanici_adi}" bulunamadı — önce "İlk Yatırım Yükle" ile ekleyin`);
      atlanan++; return;
    }

    const tarih = tarihNormalize(tarihHam);
    const yKey = `${mevcut.id}|${tarih}|${normMiktar(yatirim)}`;
    if (yatirimKeySet.has(yKey)) { degismeyen++; return; }
    yatirimKeySet.add(yKey);

    mevcut.yatirim_miktari = yatirim;
    mevcut.son_yatirim_tarihi = tarih;
    mevcut.son_iletisim_tarihi = tarih;
    guncellenecekUyeler.set(mevcut.id, mevcut);
    eklenecekYatirimlar.push({ id: uuidv4(), uye_id: mevcut.id, miktar: yatirim, tarih, not: 'Excel — tekrar yatırım', kullanici_id: mevcut.temsilci_id, olusturma_tarihi: bugunISO });
    eklenecekIslemler.push({ id: uuidv4(), uye_id: mevcut.id, kullanici_id: k.id, islem: `Excel: Tekrar yatırım ${yatirim} — sayaç sıfırlandı`, tarih: bugunISO });
    guncellenen++;
  });

  for (const [, u] of guncellenecekUyeler) await tablo('uyeler').kaydet(u);
  for (const y of eklenecekYatirimlar) await tablo('yatirimlar').ekle(y);
  for (const it of eklenecekIslemler) await tablo('islemler').ekle(it);

  res.json({ basarili: true, guncellenen, degismeyen, atlanan, toplam: rows.length, hatalar: hatalar.slice(0, 100) });
}));

module.exports = router;
