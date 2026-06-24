const express = require('express');
const router = express.Router();
const { tablo, uuidv4, paraDegeri } = require('../db');
const { girisGerekli, yoneticiGerekli, uyeyeErisebilir } = require('../middleware/auth');

const sar = fn => (req, res) => fn(req, res).catch(e => { console.error('[raporlar]', e); res.status(500).json({ hata: 'Sunucu hatası' }); });

function gunFark(tarih) {
  const bugun = new Date(); bugun.setHours(0,0,0,0);
  return Math.floor((bugun - new Date(tarih + 'T00:00:00')) / 86400000);
}
function haftaBaslangic() {
  const d = new Date(); d.setHours(0,0,0,0);
  d.setDate(d.getDate() - d.getDay() + 1);
  return d.toISOString().split('T')[0];
}
function ayBaslangic() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01`;
}

router.get('/istatistik/temsilciler', yoneticiGerekli, sar(async (req, res) => {
  const { aralik } = req.query;
  let baslangic;
  if (aralik === 'bugun') baslangic = new Date().toISOString().split('T')[0];
  else if (aralik === 'hafta') baslangic = haftaBaslangic();
  else baslangic = ayBaslangic();

  const k = req.session.kullanici;
  let temsilciler = await tablo('kullanicilar').nerede('rol', 'temsilci');
  if (k.rol === 'yonetici') temsilciler = temsilciler.filter(t => t.departman_id === k.departman_id);
  else if (k.rol === 'mudur' && req.query.departman_id) temsilciler = temsilciler.filter(t => t.departman_id === req.query.departman_id);

  const [tumUyeler, tumYatirimlar, tumAramaLoglari] = await Promise.all([
    tablo('uyeler').hepsi(), tablo('yatirimlar').hepsi(), tablo('arama_loglari').hepsi()
  ]);

  const son24 = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  const liste = temsilciler.map(t => {
    const benim_uyelerim = tumUyeler.filter(u => u.temsilci_id === t.id);
    const uye_idler = benim_uyelerim.map(u => u.id);
    const son24_yeni = benim_uyelerim.filter(u => u.olusturma_tarihi && u.olusturma_tarihi >= son24).length;

    const donem_uyeler = benim_uyelerim.filter(u => u.olusturma_tarihi && u.olusturma_tarihi.split('T')[0] >= baslangic);
    const donem_yatirimlar = tumYatirimlar.filter(y => uye_idler.includes(y.uye_id) && y.tarih >= baslangic);
    const donem_aramalar = tumAramaLoglari.filter(a => uye_idler.includes(a.uye_id) && a.tarih && a.tarih.split('T')[0] >= baslangic);

    const aktif = benim_uyelerim;
    const riskli = benim_uyelerim.filter(u => u.riskli).length;
    const acik_kalan = aktif.filter(u => gunFark(u.son_iletisim_tarihi || u.son_yatirim_tarihi) >= 5).length;

    const tekrar_yatirim = donem_yatirimlar.filter(y => y.not !== 'İlk yatırım' && y.not !== 'Betco otomatik — ilk yatırım').length;
    const donusum_orani = donem_aramalar.length > 0 ? Math.round((tekrar_yatirim / donem_aramalar.length) * 100) : 0;
    const toplam_tutar = donem_yatirimlar.reduce((acc, y) => acc + (paraDegeri(y.miktar)), 0);

    const cevapsiz = benim_uyelerim.filter(u => u.arama_durumu === 'Cevapsız').length;
    const mesgul = benim_uyelerim.filter(u => u.arama_durumu === 'Meşgul').length;
    const ilgilenmiyor = benim_uyelerim.filter(u => u.arama_durumu === 'İlgilenmiyor').length;
    const ulasildi = benim_uyelerim.filter(u => u.arama_durumu === 'Ulaşıldı').length;

    return {
      id: t.id, ad: t.ad, kullanici_adi: t.kullanici_adi, aktif: t.aktif,
      toplam_uye: benim_uyelerim.length,
      donem_yeni_uye: donem_uyeler.length,
      son24_yeni,
      aktif_uye: benim_uyelerim.length - riskli,
      riskli, acik_kalan,
      toplam_arama: donem_aramalar.length,
      tekrar_yatirim, donusum_orani,
      toplam_tutar: toplam_tutar.toLocaleString('tr-TR'),
      arama_durumu: { cevapsiz, mesgul, ilgilenmiyor, ulasildi }
    };
  });

  liste.sort((a, b) => paraDegeri(b.toplam_tutar) - paraDegeri(a.toplam_tutar));
  res.json(liste);
}));

router.get('/ozet', yoneticiGerekli, sar(async (req, res) => {
  const { aralik } = req.query;
  const k = req.session.kullanici;
  let uyeler = await tablo('uyeler').hepsi();
  if (k.rol === 'yonetici') uyeler = uyeler.filter(u => u.departman_id === k.departman_id);
  else if (k.rol === 'mudur' && req.query.departman_id) uyeler = uyeler.filter(u => u.departman_id === req.query.departman_id);
  const uyeIdSet = new Set(uyeler.map(u => u.id));
  const yatirimlar = (await tablo('yatirimlar').hepsi()).filter(y => uyeIdSet.has(y.uye_id));

  let baslangic;
  if (aralik === 'bugun') baslangic = new Date().toISOString().split('T')[0];
  else if (aralik === 'hafta') baslangic = haftaBaslangic();
  else baslangic = ayBaslangic();

  const filtreli_yatirim = yatirimlar.filter(y => y.tarih >= baslangic);
  const filtreli_uye = uyeler.filter(u => u.olusturma_tarihi >= baslangic + 'T00:00:00');
  const toplam_tutar = filtreli_yatirim.reduce((acc, y) => acc + (paraDegeri(y.miktar)), 0);

  const gunler = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const tarih = d.toISOString().split('T')[0];
    const gun_yatirim = yatirimlar.filter(y => y.tarih === tarih);
    const gun_tutar = gun_yatirim.reduce((acc, y) => acc + (paraDegeri(y.miktar)), 0);
    gunler.push({ tarih, adet: gun_yatirim.length, tutar: gun_tutar });
  }

  res.json({
    yatirim_adedi: filtreli_yatirim.length,
    toplam_tutar: toplam_tutar.toLocaleString('tr-TR'),
    yeni_uye: filtreli_uye.length,
    son_7_gun: gunler
  });
}));

const ARAMA_SONUC_SECENEKLERI = {
  'Telefon': ['Ulaşıldı','Meşgul','Cevapsız','Tekrar Aranacak','Kapalı Hat','Yanlış Numara','Diğer'],
  'WhatsApp': ['Yanıt Verdi','Okundu, yanıt yok','Yanıt vermedi','Tekrar mesaj atılacak','Engelledi/Blokladı','Hatalı Numara','Diğer']
};

router.post('/arama-log', girisGerekli, sar(async (req, res) => {
  const { uye_id, tip, sonuc, not, ss_onay } = req.body;
  if (!uye_id || !tip) return res.status(400).json({ hata: 'Üye ve iletişim türü zorunlu' });
  if (!ARAMA_SONUC_SECENEKLERI[tip]) return res.status(400).json({ hata: 'Geçersiz iletişim türü' });
  if (!sonuc || !ARAMA_SONUC_SECENEKLERI[tip].includes(sonuc)) return res.status(400).json({ hata: 'Geçersiz sonuç seçimi' });
  if (sonuc === 'Diğer' && (!not || !not.trim())) return res.status(400).json({ hata: '"Diğer" seçildiğinde not zorunludur' });
  if (tip === 'WhatsApp' && ss_onay !== true) return res.status(400).json({ hata: 'WhatsApp logu için ekran görüntüsü onayı zorunludur' });

  const uye = await tablo('uyeler').bul(uye_id);
  if (!uye) return res.status(404).json({ hata: 'Üye bulunamadı' });
  if (!uyeyeErisebilir(req.session.kullanici, uye)) return res.status(403).json({ hata: 'Bu üye üzerinde yetkiniz yok' });
  const bugun = new Date().toISOString().split('T')[0];

  await tablo('uyeler').guncelle(uye_id, {
    son_iletisim_tarihi: bugun,
    son_iletisim_zamani: new Date().toISOString(),
    son_iletisim_yontemi: tip,
    arama_durumu: sonuc
  });

  const logKaydi = {
    id: uuidv4(),
    uye_id, tip, sonuc: sonuc || '', not: not || '',
    kullanici_id: req.session.kullanici.id,
    kullanici_ad: req.session.kullanici.ad,
    tarih: new Date().toISOString()
  };
  if (tip === 'WhatsApp') logKaydi.ss_onay = true;
  await tablo('arama_loglari').ekle(logKaydi);
  await tablo('islemler').ekle({
    id: uuidv4(), uye_id, kullanici_id: req.session.kullanici.id,
    islem: `${tip}: ${sonuc} — sayaç sıfırlandı`, tarih: new Date().toISOString()
  });
  res.json({ basarili: true });
}));

router.get('/arama-log/:uye_id', girisGerekli, sar(async (req, res) => {
  const uye = await tablo('uyeler').bul(req.params.uye_id);
  if (!uye) return res.status(404).json({ hata: 'Üye bulunamadı' });
  if (!uyeyeErisebilir(req.session.kullanici, uye)) return res.status(403).json({ hata: 'Yetkiniz yok' });
  const loglar = (await tablo('arama_loglari').nerede('uye_id', req.params.uye_id))
    .sort((a,b) => b.tarih.localeCompare(a.tarih));
  res.json(loglar);
}));

router.get('/giris-log', yoneticiGerekli, sar(async (req, res) => {
  const k = req.session.kullanici;
  let loglar = await tablo('giris_loglari').hepsi();
  if (k.rol === 'yonetici') {
    const benimDepartman = (await tablo('kullanicilar').hepsi())
      .filter(u => u.departman_id === k.departman_id)
      .map(u => u.id);
    const izinli = new Set(benimDepartman);
    loglar = loglar.filter(l => izinli.has(l.kullanici_id));
  }
  loglar = loglar.sort((a,b) => b.tarih.localeCompare(a.tarih)).slice(0, 100);
  res.json(loglar);
}));

router.get('/export/uyeler', yoneticiGerekli, sar(async (req, res) => {
  const { temsilci_id } = req.query;
  const k = req.session.kullanici;
  let uyeler = await tablo('uyeler').hepsi();
  if (k.rol === 'yonetici') uyeler = uyeler.filter(u => u.departman_id === k.departman_id);
  if (temsilci_id) uyeler = uyeler.filter(u => u.temsilci_id === temsilci_id);

  const kullanicilar = await tablo('kullanicilar').hepsi();
  const yatirimlar = await tablo('yatirimlar').hepsi();

  const satirlar = uyeler.map(u => {
    const temsilci = kullanicilar.find(x => x.id === u.temsilci_id);
    const uye_yatirimlar = yatirimlar.filter(y => y.uye_id === u.id);
    const toplam = uye_yatirimlar.reduce((acc, y) => acc + (paraDegeri(y.miktar)), 0);
    const gun = Math.floor((new Date() - new Date(u.son_yatirim_tarihi + 'T00:00:00')) / 86400000);
    return [
      u.ad, u.kullanici_adi || '', u.telefon || '',
      u.yatirim_miktari || '', u.son_yatirim_tarihi,
      gun, (u.riskli ? 'RİSKLİ — ' : '') + (gun >= 5 ? 'Kaçırılan' : gun >= 3 ? 'Yaklaşıyor' : 'Zamanında'),
      temsilci ? temsilci.ad : '', uye_yatirimlar.length, toplam,
      u.not || ''
    ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(',');
  });

  const baslik = '"Ad Soyad","Kullanıcı Adı","Telefon","Son Yatırım","Yatırım Tarihi","Geçen Gün","Durum","Temsilci","Yatırım Sayısı","Toplam Tutar","Not"';
  const csv = '\uFEFF' + baslik + '\n' + satirlar.join('\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="uyeler_${new Date().toISOString().split('T')[0]}.csv"`);
  res.send(csv);
}));

module.exports = router;
