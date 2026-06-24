function girisGerekli(req, res, next) {
  if (!req.session.kullanici) {
    return res.status(401).json({ hata: 'Giriş yapmanız gerekiyor' });
  }
  next();
}

function yoneticiGerekli(req, res, next) {
  const k = req.session.kullanici;
  if (!k || (k.rol !== 'yonetici' && k.rol !== 'mudur')) {
    return res.status(403).json({ hata: 'Bu işlem için yönetici yetkisi gerekiyor' });
  }
  next();
}

function mudurGerekli(req, res, next) {
  const k = req.session.kullanici;
  if (!k || k.rol !== 'mudur') {
    return res.status(403).json({ hata: 'Bu işlem için müdür yetkisi gerekiyor' });
  }
  next();
}

function uyeyeErisebilir(kullanici, uye) {
  if (!uye) return false;
  if (kullanici.rol === 'mudur') return true;
  if (kullanici.rol === 'yonetici') return uye.departman_id === kullanici.departman_id;
  return uye.temsilci_id === kullanici.id;
}

function personeliYonetebilir(kullanici, hedef) {
  if (!hedef) return false;
  if (kullanici.rol === 'mudur') return true;
  if (kullanici.rol === 'yonetici') return hedef.departman_id === kullanici.departman_id;
  return false;
}

module.exports = { girisGerekli, yoneticiGerekli, mudurGerekli, uyeyeErisebilir, personeliYonetebilir };
