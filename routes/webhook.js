const express = require('express');
const router = express.Router();
const { tablo, uuidv4 } = require('../db');

const sar = fn => (req, res) => fn(req, res).catch(e => { console.error('[webhook]', e); res.status(500).json({ hata: 'Sunucu hatası' }); });

router.post('/webhook/yatirim', sar(async (req, res) => {
  const { kullanici_adi, ad_soyad, telefon, miktar, tarih, personel_adi } = req.body;
  if (!kullanici_adi || !miktar) return res.status(400).json({ hata: 'kullanici_adi ve miktar zorunlu' });

  const yatirim_tarihi = tarih || new Date().toISOString().split('T')[0];

  let temsilci = null;
  if (personel_adi) {
    const aranan = personel_adi.toLowerCase().trim();
    const tumKull = await tablo('kullanicilar').hepsi();
    temsilci = tumKull.find(k =>
      k.aktif && (
        k.ad.toLowerCase() === aranan ||
        k.ad.toLowerCase().includes(aranan) ||
        k.kullanici_adi.toLowerCase() === aranan
      )
    );
  }
  if (!temsilci) {
    temsilci = await tablo('kullanicilar').bulAlan('kullanici_adi', 'admin');
  }

  const mevcutUye = await tablo('uyeler').bulAlan('kullanici_adi', kullanici_adi);

  if (mevcutUye) {
    await tablo('uyeler').guncelle(mevcutUye.id, {
      yatirim_miktari: miktar,
      son_yatirim_tarihi: yatirim_tarihi,
      son_iletisim_tarihi: yatirim_tarihi
    });
    await tablo('yatirimlar').ekle({
      id: uuidv4(), uye_id: mevcutUye.id, miktar, tarih: yatirim_tarihi,
      not: 'Betco otomatik — tekrar yatırım', kullanici_id: temsilci.id, olusturma_tarihi: new Date().toISOString()
    });
    await tablo('islemler').ekle({
      id: uuidv4(), uye_id: mevcutUye.id, kullanici_id: temsilci.id,
      islem: `Betco: Tekrar yatırım ${miktar} — sayaç sıfırlandı`, tarih: new Date().toISOString()
    });
    return res.json({ basarili: true, islem: 'guncellendi', uye_id: mevcutUye.id });
  }

  const yeniUye = {
    id: uuidv4(),
    ad: ad_soyad || kullanici_adi,
    kullanici_adi,
    telefon: telefon || '',
    yatirim_miktari: miktar,
    son_yatirim_tarihi: yatirim_tarihi,
    son_iletisim_tarihi: null,
    not: '',
    arama_durumu: null,
    temsilci_id: temsilci.id,
    departman_id: temsilci.departman_id || null,
    riskli: false,
    riskli_tarihi: null,
    kaynak: 'betco',
    olusturma_tarihi: new Date().toISOString()
  };

  await tablo('uyeler').ekle(yeniUye);
  await tablo('yatirimlar').ekle({
    id: uuidv4(), uye_id: yeniUye.id, miktar, tarih: yatirim_tarihi,
    not: 'Betco otomatik — ilk yatırım', kullanici_id: temsilci.id, olusturma_tarihi: new Date().toISOString()
  });
  await tablo('islemler').ekle({
    id: uuidv4(), uye_id: yeniUye.id, kullanici_id: temsilci.id,
    islem: `Betco: İlk yatırım ${miktar}`, tarih: new Date().toISOString()
  });

  res.json({ basarili: true, islem: 'olusturuldu', uye_id: yeniUye.id });
}));

router.post('/webhook/arama-durumu', sar(async (req, res) => {
  const { uye_id, durum } = req.body;
  const gecerli = ['Cevapsız', 'Meşgul', 'İlgilenmiyor', 'Ulaşıldı'];
  if (!gecerli.includes(durum)) return res.status(400).json({ hata: 'Geçersiz durum' });
  await tablo('uyeler').guncelle(uye_id, { arama_durumu: durum });
  res.json({ basarili: true });
}));

router.get('/webhook/test', (req, res) => {
  res.json({ basarili: true, mesaj: 'Webhook endpoint aktif', zaman: new Date().toISOString() });
});

module.exports = router;
