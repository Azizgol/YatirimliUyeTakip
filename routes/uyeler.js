const express = require('express');
const router = express.Router();
const { tablo, sorgu, uuidv4, paraDegeri } = require('../db');
const { girisGerekli, yoneticiGerekli, uyeyeErisebilir } = require('../middleware/auth');

const sar = fn => (req, res) => fn(req, res).catch(e => { console.error('[uyeler]', e); res.status(500).json({ hata: 'Sunucu hatası' }); });

function uyeGetir(u, kullanicilar, departmanlar) {
  const temsilci = kullanicilar.find(x => x.id === u.temsilci_id);
  const departman = u.departman_id ? departmanlar.find(x => x.id === u.departman_id) : null;
  const sayac_tarihi = u.son_iletisim_tarihi || u.son_yatirim_tarihi;
  return { ...u, temsilci_ad: temsilci ? temsilci.ad : '—', departman_ad: departman ? departman.ad : '—', sayac_tarihi };
}

function vip90GunHaritasi(yatirimlar) {
  const sinir = new Date(); sinir.setDate(sinir.getDate() - 90);
  const sinirStr = sinir.toISOString().split('T')[0];
  const harita = {};
  yatirimlar.forEach(y => {
    if (y.tarih >= sinirStr) harita[y.uye_id] = (harita[y.uye_id] || 0) + paraDegeri(y.miktar);
  });
  return harita;
}
function vipDurumu(toplam90) {
  if (toplam90 >= 10000) return 'vip';
  if (toplam90 >= 8500) return 'yakin';
  return null;
}

function yatirimOzetHaritasi(yatirimlar) {
  const harita = {};
  yatirimlar.forEach(y => {
    const o = harita[y.uye_id] || (harita[y.uye_id] = { ilk: null, son: null, toplam: 0, adet: 0, ilkTarih: null, sonTarih: null });
    o.toplam += paraDegeri(y.miktar);
    o.adet += 1;
    if (o.ilkTarih === null || y.tarih < o.ilkTarih) { o.ilkTarih = y.tarih; o.ilk = y.miktar; }
    if (o.sonTarih === null || y.tarih >= o.sonTarih) { o.sonTarih = y.tarih; o.son = y.miktar; }
  });
  return harita;
}

function cekimToplamHaritasi(cekimler) {
  const harita = {};
  cekimler.forEach(c => harita[c.uye_id] = (harita[c.uye_id] || 0) + paraDegeri(c.miktar));
  return harita;
}

function gorunurFiltre(kullanici, uyeler) {
  if (kullanici.rol === 'mudur') return uyeler;
  if (kullanici.rol === 'yonetici') return uyeler.filter(u => u.departman_id === kullanici.departman_id);
  return uyeler.filter(u => u.temsilci_id === kullanici.id);
}

router.get('/uyeler', girisGerekli, sar(async (req, res) => {
  const k = req.session.kullanici;
  const [tumUyeler, yatirimlar, cekimler, kullanicilar, departmanlar] = await Promise.all([
    tablo('uyeler').hepsi(), tablo('yatirimlar').hepsi(), tablo('cekimler').hepsi(),
    tablo('kullanicilar').hepsi(), tablo('departmanlar').hepsi()
  ]);
  let uyeler = gorunurFiltre(k, tumUyeler);
  const vipHarita = vip90GunHaritasi(yatirimlar);
  const yatirimOzet = yatirimOzetHaritasi(yatirimlar);
  const cekimToplam = cekimToplamHaritasi(cekimler);
  uyeler = uyeler.map(u => {
    const g = uyeGetir(u, kullanicilar, departmanlar);
    const toplam90 = vipHarita[u.id] || 0;
    g.vip_90gun = toplam90;
    g.vip_durum = vipDurumu(toplam90);
    const oz = yatirimOzet[u.id];
    g.ilk_yatirim = oz ? oz.ilk : (u.yatirim_miktari || '');
    g.son_yatirim_miktari = oz ? oz.son : (u.yatirim_miktari || '');
    g.toplam_yatirim = oz ? oz.toplam : paraDegeri(u.yatirim_miktari || 0);
    g.yatirim_adedi = oz ? oz.adet : (u.yatirim_miktari ? 1 : 0);
    g.toplam_cekim = cekimToplam[u.id] || 0;
    return g;
  });
  uyeler.sort((a, b) => (a.sayac_tarihi || '').localeCompare(b.sayac_tarihi || ''));
  res.json(uyeler);
}));

router.post('/uyeler', yoneticiGerekli, sar(async (req, res) => {
  const k = req.session.kullanici;
  const { ad, kullanici_adi, telefon, yatirim_miktari, son_yatirim_tarihi } = req.body;
  const not = req.body.not || '';
  if (!ad || !kullanici_adi || !son_yatirim_tarihi) return res.status(400).json({ hata: 'Ad, kullanıcı adı ve tarih zorunlu' });

  const temsilci_id = req.body.temsilci_id || k.id;
  const temsilci = await tablo('kullanicilar').bul(temsilci_id);
  if (!temsilci) return res.status(400).json({ hata: 'Geçersiz temsilci seçimi' });
  if (k.rol === 'yonetici' && temsilci.departman_id !== k.departman_id) {
    return res.status(403).json({ hata: 'Sadece kendi departmanınıza üye ekleyebilirsiniz' });
  }
  const departman_id = temsilci.departman_id;

  const uye = {
    id: uuidv4(), ad, kullanici_adi, telefon: telefon||'', yatirim_miktari: yatirim_miktari||'',
    son_yatirim_tarihi, son_iletisim_tarihi: null,
    not, temsilci_id, departman_id, riskli: false, riskli_tarihi: null,
    arama_durumu: null, olusturma_tarihi: new Date().toISOString()
  };
  await tablo('uyeler').ekle(uye);
  if (yatirim_miktari) {
    await tablo('yatirimlar').ekle({ id: uuidv4(), uye_id: uye.id, miktar: yatirim_miktari, tarih: son_yatirim_tarihi, not: 'İlk yatırım', kullanici_id: temsilci_id, olusturma_tarihi: new Date().toISOString() });
  }
  await tablo('islemler').ekle({ id: uuidv4(), uye_id: uye.id, kullanici_id: k.id, islem: 'Üye eklendi', tarih: new Date().toISOString() });
  res.json({ basarili: true, id: uye.id });
}));

router.put('/uyeler/:id', girisGerekli, sar(async (req, res) => {
  const uye = await tablo('uyeler').bul(req.params.id);
  if (!uye) return res.status(404).json({ hata: 'Üye bulunamadı' });
  const k = req.session.kullanici;
  if (k.rol === 'temsilci' || !uyeyeErisebilir(k, uye)) return res.status(403).json({ hata: 'Bu üye üzerinde yetkiniz yok' });
  const { ad, kullanici_adi, telefon, yatirim_miktari, son_yatirim_tarihi } = req.body;
  const not = req.body.not || '';
  await tablo('uyeler').guncelle(req.params.id, { ad, kullanici_adi, telefon, yatirim_miktari, son_yatirim_tarihi, not });
  await tablo('islemler').ekle({ id: uuidv4(), uye_id: req.params.id, kullanici_id: k.id, islem: 'Bilgiler güncellendi', tarih: new Date().toISOString() });
  res.json({ basarili: true });
}));

router.post('/uyeler/:id/yatirim', yoneticiGerekli, sar(async (req, res) => {
  const uye = await tablo('uyeler').bul(req.params.id);
  if (!uye) return res.status(404).json({ hata: 'Üye bulunamadı' });
  const k = req.session.kullanici;
  if (!uyeyeErisebilir(k, uye)) return res.status(403).json({ hata: 'Bu üye üzerinde yetkiniz yok' });
  const { miktar, tarih, not } = req.body;
  if (!miktar || !tarih) return res.status(400).json({ hata: 'Miktar ve tarih zorunlu' });
  await tablo('uyeler').guncelle(req.params.id, { yatirim_miktari: miktar, son_yatirim_tarihi: tarih, son_iletisim_tarihi: tarih });
  await tablo('yatirimlar').ekle({ id: uuidv4(), uye_id: req.params.id, miktar, tarih, not: not||'', kullanici_id: uye.temsilci_id, olusturma_tarihi: new Date().toISOString() });
  await tablo('islemler').ekle({ id: uuidv4(), uye_id: req.params.id, kullanici_id: k.id, islem: `Yeni yatırım: ${miktar} — sayaç sıfırlandı`, tarih: new Date().toISOString() });
  res.json({ basarili: true });
}));

router.get('/uyeler/:id/yatirimlar', girisGerekli, sar(async (req, res) => {
  const uye = await tablo('uyeler').bul(req.params.id);
  if (!uye) return res.status(404).json({ hata: 'Üye bulunamadı' });
  if (!uyeyeErisebilir(req.session.kullanici, uye)) return res.status(403).json({ hata: 'Yetkiniz yok' });
  const kullanicilar = await tablo('kullanicilar').hepsi();
  const yatirimlar = (await tablo('yatirimlar').nerede('uye_id', req.params.id))
    .map(y => { const kul = kullanicilar.find(x => x.id === y.kullanici_id); return { ...y, kullanici_ad: kul ? kul.ad : '—' }; })
    .sort((a, b) => b.tarih.localeCompare(a.tarih));
  res.json(yatirimlar);
}));

router.get('/uyeler/:id/cekimler', girisGerekli, sar(async (req, res) => {
  const uye = await tablo('uyeler').bul(req.params.id);
  if (!uye) return res.status(404).json({ hata: 'Üye bulunamadı' });
  if (!uyeyeErisebilir(req.session.kullanici, uye)) return res.status(403).json({ hata: 'Yetkiniz yok' });
  const kullanicilar = await tablo('kullanicilar').hepsi();
  const cekimler = (await tablo('cekimler').nerede('uye_id', req.params.id))
    .map(c => { const kul = kullanicilar.find(x => x.id === c.kullanici_id); return { ...c, kullanici_ad: kul ? kul.ad : '—' }; })
    .sort((a, b) => b.tarih.localeCompare(a.tarih));
  res.json(cekimler);
}));

router.post('/uyeler/:id/riskli', yoneticiGerekli, sar(async (req, res) => {
  const uye = await tablo('uyeler').bul(req.params.id);
  if (!uye) return res.status(404).json({ hata: 'Üye bulunamadı' });
  if (!uyeyeErisebilir(req.session.kullanici, uye)) return res.status(403).json({ hata: 'Bu üye üzerinde yetkiniz yok' });
  const yeniDurum = !uye.riskli;
  await tablo('uyeler').guncelle(req.params.id, { riskli: yeniDurum, riskli_tarihi: yeniDurum ? new Date().toISOString() : null });
  await tablo('islemler').ekle({ id: uuidv4(), uye_id: req.params.id, kullanici_id: req.session.kullanici.id, islem: yeniDurum ? 'Riskli olarak işaretlendi' : 'Riskli işareti kaldırıldı', tarih: new Date().toISOString() });
  res.json({ basarili: true, riskli: yeniDurum });
}));

router.delete('/uyeler/:id', yoneticiGerekli, sar(async (req, res) => {
  const uye = await tablo('uyeler').bul(req.params.id);
  if (!uye) return res.status(404).json({ hata: 'Üye bulunamadı' });
  if (!uyeyeErisebilir(req.session.kullanici, uye)) return res.status(403).json({ hata: 'Bu üye üzerinde yetkiniz yok' });
  await sorgu(`DELETE FROM islemler WHERE veri->>'uye_id' = $1`, [req.params.id]);
  await sorgu(`DELETE FROM yatirimlar WHERE veri->>'uye_id' = $1`, [req.params.id]);
  await sorgu(`DELETE FROM cekimler WHERE veri->>'uye_id' = $1`, [req.params.id]);
  await sorgu(`DELETE FROM arama_loglari WHERE veri->>'uye_id' = $1`, [req.params.id]);
  await tablo('uyeler').sil(req.params.id);
  res.json({ basarili: true });
}));

router.post('/uyeler/:id/devret', yoneticiGerekli, sar(async (req, res) => {
  const { yeni_temsilci_id } = req.body;
  if (!yeni_temsilci_id) return res.status(400).json({ hata: 'Yeni temsilci seçilmeli' });
  const uye = await tablo('uyeler').bul(req.params.id);
  if (!uye) return res.status(404).json({ hata: 'Üye bulunamadı' });
  const yeniTemsilci = await tablo('kullanicilar').bul(yeni_temsilci_id);
  if (!yeniTemsilci) return res.status(404).json({ hata: 'Temsilci bulunamadı' });

  const k = req.session.kullanici;
  if (k.rol === 'yonetici') {
    if (uye.departman_id !== k.departman_id || yeniTemsilci.departman_id !== k.departman_id) {
      return res.status(403).json({ hata: 'Sadece kendi departmanınız içinde devredebilirsiniz' });
    }
  }
  const eskiTemsilci = await tablo('kullanicilar').bul(uye.temsilci_id);
  await tablo('uyeler').guncelle(req.params.id, { temsilci_id: yeni_temsilci_id, departman_id: yeniTemsilci.departman_id });
  await tablo('islemler').ekle({ id: uuidv4(), uye_id: req.params.id, kullanici_id: k.id, islem: `Devredildi: ${eskiTemsilci ? eskiTemsilci.ad : '?'} → ${yeniTemsilci.ad}`, tarih: new Date().toISOString() });
  res.json({ basarili: true });
}));

router.post('/toplu-devret', yoneticiGerekli, sar(async (req, res) => {
  const { eski_temsilci_id, yeni_temsilci_id } = req.body;
  if (!eski_temsilci_id || !yeni_temsilci_id) return res.status(400).json({ hata: 'Her iki temsilci de seçilmeli' });
  if (eski_temsilci_id === yeni_temsilci_id) return res.status(400).json({ hata: 'Aynı temsilci seçilemez' });

  const eskiTemsilci = await tablo('kullanicilar').bul(eski_temsilci_id);
  const yeniTemsilci = await tablo('kullanicilar').bul(yeni_temsilci_id);
  if (!eskiTemsilci || !yeniTemsilci) return res.status(404).json({ hata: 'Temsilci bulunamadı' });

  const k = req.session.kullanici;
  if (k.rol === 'yonetici') {
    if (eskiTemsilci.departman_id !== k.departman_id || yeniTemsilci.departman_id !== k.departman_id) {
      return res.status(403).json({ hata: 'Sadece kendi departmanınız içinde devredebilirsiniz' });
    }
  }

  const uyeler = await tablo('uyeler').nerede('temsilci_id', eski_temsilci_id);
  let sayac = 0;
  for (const u of uyeler) {
    await tablo('uyeler').guncelle(u.id, { temsilci_id: yeni_temsilci_id, departman_id: yeniTemsilci.departman_id });
    await tablo('islemler').ekle({ id: uuidv4(), uye_id: u.id, kullanici_id: k.id, islem: `Toplu devir: ${eskiTemsilci.ad} → ${yeniTemsilci.ad}`, tarih: new Date().toISOString() });
    sayac++;
  }
  res.json({ basarili: true, adet: sayac, mesaj: `${sayac} üye ${yeniTemsilci.ad} adlı temsilciye devredildi` });
}));

router.get('/uyeler/:id/islemler', girisGerekli, sar(async (req, res) => {
  const uye = await tablo('uyeler').bul(req.params.id);
  if (!uye) return res.status(404).json({ hata: 'Üye bulunamadı' });
  if (!uyeyeErisebilir(req.session.kullanici, uye)) return res.status(403).json({ hata: 'Yetkiniz yok' });
  const kullanicilar = await tablo('kullanicilar').hepsi();
  const islemler = (await tablo('islemler').nerede('uye_id', req.params.id))
    .map(i => { const kul = kullanicilar.find(x => x.id === i.kullanici_id); return { ...i, kullanici_ad: kul ? kul.ad : '—' }; })
    .sort((a,b) => b.tarih.localeCompare(a.tarih));
  res.json(islemler);
}));

router.get('/istatistikler', girisGerekli, sar(async (req, res) => {
  const k = req.session.kullanici;
  const [tumUyeler, yatirimlar, kullanicilar, departmanlar] = await Promise.all([
    tablo('uyeler').hepsi(), tablo('yatirimlar').hepsi(), tablo('kullanicilar').hepsi(), tablo('departmanlar').hepsi()
  ]);
  let uyeler = tumUyeler;
  if (k.rol === 'mudur') {   }
  else if (k.rol === 'yonetici') uyeler = uyeler.filter(u => u.departman_id === k.departman_id);
  else uyeler = uyeler.filter(u => u.temsilci_id === k.id);

  const bugun = new Date(); bugun.setHours(0,0,0,0);
  function gun(t) { return Math.floor((bugun - new Date(t + 'T00:00:00')) / 86400000); }
  const acil = uyeler.filter(u => gun(u.son_iletisim_tarihi || u.son_yatirim_tarihi) >= 5).length;
  const yaklasan = uyeler.filter(u => { const g = gun(u.son_iletisim_tarihi || u.son_yatirim_tarihi); return g >= 3 && g < 5; }).length;
  const riskli = uyeler.filter(u => u.riskli).length;

  const vipHarita = vip90GunHaritasi(yatirimlar);
  let vip = 0, vip_yakin = 0;
  uyeler.forEach(u => {
    const d = vipDurumu(vipHarita[u.id] || 0);
    if (d === 'vip') vip++;
    else if (d === 'yakin') vip_yakin++;
  });

  const uyeIdSet = new Set(uyeler.map(u => u.id));
  const uyeMap = new Map(uyeler.map(u => [u.id, u]));
  const ayBasi = new Date(); ayBasi.setDate(1); ayBasi.setHours(0,0,0,0);
  const ayBasiStr = ayBasi.toISOString().split('T')[0];
  let toplam_yatirim = 0, bu_ay_yatirim = 0;
  const depToplam = {};
  yatirimlar.forEach(y => {
    if (!uyeIdSet.has(y.uye_id)) return;
    const m = paraDegeri(y.miktar);
    toplam_yatirim += m;
    if (y.tarih >= ayBasiStr) bu_ay_yatirim += m;
    const u = uyeMap.get(y.uye_id);
    const dep = (u && u.departman_id) ? u.departman_id : 'yok';
    depToplam[dep] = (depToplam[dep] || 0) + m;
  });

  let gorunurDep = departmanlar;
  if (k.rol !== 'mudur' && k.departman_id) gorunurDep = departmanlar.filter(d => d.id === k.departman_id);
  const departman_yatirim = gorunurDep
    .map(d => ({ ad: d.ad, toplam: depToplam[d.id] || 0 }))
    .sort((a, b) => b.toplam - a.toplam);

  const kritik_uyeler = (k.rol === 'temsilci') ? [] : uyeler
    .filter(u => !u.son_iletisim_tarihi && u.son_yatirim_tarihi && gun(u.son_yatirim_tarihi) >= 6)
    .map(u => {
      const t = kullanicilar.find(x => x.id === u.temsilci_id);
      return { id: u.id, ad: u.ad, kullanici_adi: u.kullanici_adi || '', gun: gun(u.son_yatirim_tarihi), temsilci_ad: t ? t.ad : '—' };
    })
    .sort((a, b) => b.gun - a.gun);

  const toplam = uyeler.length;
  res.json({
    toplam, acil, yaklasan, iyi: toplam - acil - yaklasan,
    riskli, vip, vip_yakin,
    toplam_yatirim, bu_ay_yatirim, departman_yatirim,
    kritik: kritik_uyeler.length, kritik_uyeler
  });
}));

module.exports = router;
