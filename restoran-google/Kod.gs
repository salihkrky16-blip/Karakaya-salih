// Restoran adisyon ve kasa: Google E-Tablo üzerinde çalışır.
// Sonu _ ile biten işlevler dışarıdan çağrılamaz; tarayıcı yalnızca istek() kullanır.

var MASA_SAYISI = 8;
var SAYFALAR = {
  Menü: ['Kategori', 'Ürün', 'Fiyat'],
  'Açık Masalar': ['ID', 'Masa', 'Ürün', 'Fiyat', 'Adet', 'Not', 'Garson', 'Zaman'],
  Satışlar: ['No', 'Tarih', 'Masa', 'Toplam', 'Ödeme', 'Garson', 'Ürünler', 'Durum', 'Müşteri', 'TL'],
  'Masa Müşterileri': ['Masa', 'Müşteri'],
  // Veresiye satışlar Satışlar sayfasındadır; burada tahsilatlar ve elle yazılan borçlar durur.
  'Veresiye Hareketleri': ['No', 'Tarih', 'Müşteri', 'Tür', 'Tutar', 'Ödeme', 'TL', 'Açıklama', 'Durum'],
  Ayarlar: ['Ad', 'Görev', 'Giriş kodu', '', 'Ayar', 'Değer'],
};
var GELIR_TURLERI = ['Nakit', 'Kart', 'TR Kasa']; // Veresiye, tahsil edilene kadar gelir sayılmaz
var ORNEK_MENU = [
  ['Çorbalar', 'Mercimek Çorbası', 1500], ['Çorbalar', 'Ezogelin Çorbası', 1500],
  ['Ana Yemek', 'Izgara Köfte', 4500], ['Ana Yemek', 'Tavuk Şiş', 4000], ['Ana Yemek', 'Adana Kebap', 5000],
  ['Salata', 'Çoban Salata', 1500], ['İçecek', 'Su', 500], ['İçecek', 'Ayran', 700], ['İçecek', 'Kola', 1000],
  ['İçecek', 'Çay', 500], ['İçecek', 'Türk Kahvesi', 1000], ['Tatlı', 'Künefe', 2500], ['Tatlı', 'Sütlaç', 1500],
];

function doGet() {
  kilitli_(kur_);
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle(ayarlar_().isletme)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// Tarayıcıdan gelen tek giriş noktası. Sonuç her zaman JSON metnidir.
function istek(kod, is, veri) {
  try {
    var ben = kisi_(kod);
    var i = ISLER_.hasOwnProperty(is) && ISLER_[is];
    if (!i) hata_('Bilinmeyen işlem.');
    if (i.kasa && ben.rol !== 'kasa') hata_('Bu işlem sadece kasada yapılır.');
    veri = veri || {};
    var sonuc = i.yaz ? kilitli_(function () {
      var r = i.yap(veri, ben);
      SpreadsheetApp.flush();
      CacheService.getScriptCache().remove('durum');
      return r;
    }) : i.yap(veri, ben);
    return JSON.stringify({ sonuc: sonuc === undefined ? null : sonuc });
  } catch (e) {
    if (!e.bilinen) console.error(e);
    return JSON.stringify({ hata: e.bilinen ? e.message : 'Beklenmeyen bir hata oldu, tekrar deneyin.', tur: e.tur || '' });
  }
}

var ISLER_ = {
  durum: { yap: function (v, ben) {
    var c = CacheService.getScriptCache(), s = c.get('durum');
    if (!s) {
      var satirlar = acik_(), musteriler = musteriler_();
      s = JSON.stringify({
        ayar: ayarlar_(), urunler: menu_(),
        masalar: Array.from({ length: MASA_SAYISI }, function (_, i) {
          return { no: i + 1, musteri: musteriler[i + 1] || '', satirlar: satirlar.filter(function (x) { return x.masa === i + 1; }) };
        }),
      });
      if (s.length < 30000) c.put('durum', s, 10); // tabloda elle yapılan değişiklik en geç 10 sn sonra görünür
    }
    var d = JSON.parse(s);
    d.ben = { ad: ben.ad, rol: ben.rol };
    return d;
  } },

  // { masa, islem, urunler: [{ ad, kategori, adet } | { ad, fiyat, adet, serbest: true }] }
  siparis: { yaz: true, yap: function (v, ben) {
    var masa = masaNo_(v.masa);
    // Bağlantı koptuğu için aynı sipariş ikinci kez gelirse tekrar yazma.
    var c = CacheService.getScriptCache(), anahtar = 'islem' + metin_(v.islem, 'İşlem', 60);
    if (c.get(anahtar)) return;
    if (!Array.isArray(v.urunler) || !v.urunler.length || v.urunler.length > 100) hata_('Sipariş boş.');
    var menu = menu_(), satirlar = acik_(), simdi = Date.now();
    v.urunler.forEach(function (u) {
      var adet = u.adet, urun;
      if (!Number.isInteger(adet) || adet < 1 || adet > 999) hata_('Geçersiz adet.');
      if (u.serbest) urun = { ad: metin_(u.ad, 'Ürün adı', 60), fiyat: tutar_(u.fiyat) };
      else urun = menu.filter(function (m) { return m.ad === u.ad && m.kategori === u.kategori; })[0];
      if (!urun) hata_('"' + u.ad + '" menüden kaldırılmış.');
      var ayni = satirlar.filter(function (x) {
        return x.masa === masa && x.ad === urun.ad && x.fiyat === urun.fiyat && x.garson === ben.ad && !x.notu;
      })[0];
      if (ayni) ayni.adet += adet;
      else satirlar.push({ id: Utilities.getUuid(), masa: masa, ad: urun.ad, fiyat: urun.fiyat, adet: adet, notu: '', garson: ben.ad, zaman: simdi });
    });
    acikYaz_(satirlar);
    c.put(anahtar, '1', 21600);
  } },

  // { id, fark: 1 | -1 }, { id, sil: true } veya { id, notu }
  satir: { yaz: true, yap: function (v) {
    var satirlar = acik_();
    var s = satirlar.filter(function (x) { return x.id === v.id; })[0];
    if (!s) hata_('Bu ürün artık masada değil.');
    if (v.sil === true) s.adet = 0;
    else if (v.fark === 1 || v.fark === -1) s.adet += v.fark;
    else s.notu = metin_(v.notu, 'Not', 120, true);
    acikYaz_(satirlar.filter(function (x) { return x.adet > 0; }));
  } },

  // { masa, toplam }: siparişi satış yazmadan siler
  bosalt: { yaz: true, kasa: true, yap: function (v) {
    var masa = masaNo_(v.masa), satirlar = acik_(), toplam = 0;
    satirlar.forEach(function (x) { if (x.masa === masa) toplam += x.fiyat * x.adet; });
    if (toplam !== v.toplam) hata_('Hesap az önce değişti. Masayı tekrar kontrol edin.');
    acikYaz_(satirlar.filter(function (x) { return x.masa !== masa; }));
    musteriYaz_(masa, '');
  } },

  // { masa, ad }: ad boşsa isim silinir
  musteri: { yaz: true, yap: function (v) { musteriYaz_(masaNo_(v.masa), isim_(v.ad, true)); } },

  // { masa, odeme, toplam, musteri, tl }
  ode: { yaz: true, kasa: true, yap: function (v) {
    var masa = masaNo_(v.masa), satirlar = acik_();
    var bu = satirlar.filter(function (x) { return x.masa === masa; });
    if (v.odeme !== 'Veresiye') gelirTuru_(v.odeme);
    var musteri = v.odeme === 'Veresiye' ? isim_(v.musteri) : musteriler_()[masa] || '';
    if (!bu.length) hata_('Bu masada açık hesap yok.');
    var toplam = bu.reduce(function (t, x) { return t + x.fiyat * x.adet; }, 0);
    // Ödeme alınırken garson ürün eklediyse eski tutarla kapatma.
    if (toplam !== v.toplam) hata_('Hesap az önce değişti. Yeni tutarı kontrol edin.');
    var garsonlar = bu.map(function (x) { return x.garson; }).filter(function (g, i, a) { return a.indexOf(g) === i; });
    var urunler = bu.map(function (x) {
      return x.adet + ' × ' + x.ad + (x.notu ? ' (' + x.notu + ')' : '') + ' = ' + (x.fiyat * x.adet) / 100;
    });
    var s = sayfa_('Satışlar');
    var no = satislar_().reduce(function (n, x) { return Math.max(n, x.no); }, 0) + 1;
    ekle_(s, [[no, new Date(), masa, toplam / 100, v.odeme, garsonlar.join(', '), urunler.join('\n'), 'Tamam', musteri, tl_(v)]]);
    acikYaz_(satirlar.filter(function (x) { return x.masa !== masa; }));
    musteriYaz_(masa, '');
  } },

  kasa: { kasa: true, yap: function (v) {
    var bugun = gun_(new Date()), g = v.gun || bugun;
    if (!/^\d{4}-\d\d-\d\d$/.test(g)) hata_('Geçersiz tarih.');
    var gunluk = { Nakit: 0, Kart: 0, 'TR Kasa': 0, tl: 0, toplam: 0, adet: 0, veresiye: 0 }, aylik = 0, liste = [];
    satislar_().concat(hareketler_()).forEach(function (x) {
      if (x.gun.slice(0, 7) !== g.slice(0, 7) || x.tur === 'Borç') return;
      var gelir = !x.iptal && x.odeme !== 'Veresiye';
      if (gelir) aylik += x.toplam;
      if (x.gun !== g) return;
      liste.push(x);
      if (x.iptal) return;
      if (!x.tur) gunluk.adet++;
      if (!gelir) { gunluk.veresiye += x.toplam; return; }
      gunluk[x.odeme] = (gunluk[x.odeme] || 0) + x.toplam;
      gunluk.toplam += x.toplam;
      gunluk.tl += x.tl;
    });
    liste.sort(function (a, b) { return b.zaman - a.zaman; });
    return { gun: g, bugun: bugun, gunluk: gunluk, aylik: aylik, satislar: liste };
  } },

  veresiye: { kasa: true, yap: function () {
    var liste = veresiye_().filter(function (m) { return m.bakiye !== 0; });
    return { toplam: liste.reduce(function (t, m) { return t + m.bakiye; }, 0), musteriler: liste };
  } },

  // { islem, tur: 'Borç' | 'Tahsilat', musteri, tutar, odeme, tl, aciklama }
  hareket: { yaz: true, kasa: true, yap: function (v) {
    var c = CacheService.getScriptCache(), anahtar = 'islem' + metin_(v.islem, 'İşlem', 60);
    if (c.get(anahtar)) return;
    var musteri = isim_(v.musteri), tutar = tutar_(v.tutar), tahsilat = v.tur === 'Tahsilat';
    if (!tahsilat && v.tur !== 'Borç') hata_('Geçersiz işlem.');
    if (!tutar) hata_('Tutar sıfır olamaz.');
    if (tahsilat) {
      gelirTuru_(v.odeme);
      var m = veresiye_().filter(function (x) { return x.anahtar === anahtar_(musteri); })[0];
      if (!m || tutar > m.bakiye) hata_('Tutar kalan borçtan fazla olamaz.');
    }
    var no = hareketler_().reduce(function (n, x) { return Math.max(n, x.no); }, 0) + 1;
    ekle_(sayfa_('Veresiye Hareketleri'), [[no, new Date(), musteri, v.tur, tutar / 100, tahsilat ? v.odeme : '',
      tahsilat ? tl_(v) : '', metin_(v.aciklama, 'Açıklama', 120, true), 'Tamam']]);
    c.put(anahtar, '1', 21600);
  } },
  hareketIptal: { yaz: true, kasa: true, yap: function (v) {
    var i = oku_('Veresiye Hareketleri').findIndex(function (r) { return Number(r[0]) === v.no; });
    if (i < 0) hata_('Kayıt bulunamadı.');
    sayfa_('Veresiye Hareketleri').getRange(i + 2, 9).setValue('İptal');
  } },

  trKasa: { kasa: true, yap: function () {
    var liste = satislar_().concat(hareketler_()).filter(function (x) { return x.odeme === 'TR Kasa' && !x.iptal; })
      .sort(function (a, b) { return b.zaman - a.zaman; });
    var topla = function (ad) { return liste.reduce(function (t, x) { return t + x[ad]; }, 0); };
    return { toplam: topla('toplam'), tl: topla('tl'), tlsiz: liste.filter(function (x) { return !x.tl; }).length, adet: liste.length, liste: liste.slice(0, 200) };
  } },

  satisIptal: { yaz: true, kasa: true, yap: function (v) {
    var i = oku_('Satışlar').findIndex(function (r) { return Number(r[0]) === v.no; });
    if (i < 0) hata_('Satış bulunamadı.');
    sayfa_('Satışlar').getRange(i + 2, 8).setValue('İptal');
  } },

  // { eski: { kategori, ad } | null, kategori, ad, fiyat }
  urun: { yaz: true, kasa: true, yap: function (v) {
    var yeni = [metin_(v.kategori, 'Kategori', 40), metin_(v.ad, 'Ürün adı', 60), tutar_(v.fiyat) / 100];
    var satirlar = oku_('Menü');
    var sira = v.eski ? menuSira_(satirlar, v.eski) : -1;
    if (v.eski && sira < 0) hata_('Ürün bulunamadı.');
    var ayni = menuSira_(satirlar, v);
    if (ayni >= 0 && ayni !== sira) hata_('Bu ürün menüde zaten var.');
    if (sira >= 0) satirlar[sira] = yeni; else satirlar.push(yeni);
    yaz_('Menü', satirlar);
  } },
  urunSil: { yaz: true, kasa: true, yap: function (v) {
    var satirlar = oku_('Menü'), sira = menuSira_(satirlar, v);
    if (sira >= 0) { satirlar.splice(sira, 1); yaz_('Menü', satirlar); }
  } },
};

/* ---- Tablo ---- */
// Kod bir tablonun içinden açıldıysa onu, script.new ile açıldıysa ilk çalışmada kendi oluşturduğu tabloyu kullanır.
var TABLO_;
function tablo_() {
  if (TABLO_) return TABLO_;
  TABLO_ = SpreadsheetApp.getActiveSpreadsheet();
  if (TABLO_) return TABLO_;
  var ozellik = PropertiesService.getScriptProperties(), id = ozellik.getProperty('tablo');
  if (id) return (TABLO_ = SpreadsheetApp.openById(id));
  TABLO_ = SpreadsheetApp.create('Restoran Kayıtları');
  ozellik.setProperty('tablo', TABLO_.getId());
  return TABLO_;
}
function sayfa_(ad) { return tablo_().getSheetByName(ad); }

function oku_(ad) {
  var s = sayfa_(ad), n = s ? s.getLastRow() - 1 : 0;
  return n > 0 ? s.getRange(2, 1, n, SAYFALAR[ad].length).getValues() : [];
}
// Metinlerin başına ' koyar: "=..." formüle, "1/2" tarihe dönüşmesin. Okurken ' görünmez.
function guvenli_(satirlar) {
  return satirlar.map(function (r) {
    return r.map(function (h) { return typeof h === 'string' && h ? "'" + h : h; });
  });
}
function yaz_(ad, satirlar) {
  var s = sayfa_(ad), eski = s.getLastRow() - 1, en = SAYFALAR[ad].length;
  if (satirlar.length) s.getRange(2, 1, satirlar.length, en).setValues(guvenli_(satirlar));
  if (eski > satirlar.length) s.getRange(2 + satirlar.length, 1, eski - satirlar.length, en).clearContent();
}
function ekle_(s, satirlar) {
  s.getRange(s.getLastRow() + 1, 1, satirlar.length, satirlar[0].length).setValues(guvenli_(satirlar));
}

function kur_() {
  var dosya = tablo_();
  Object.keys(SAYFALAR).forEach(function (ad) {
    var en = SAYFALAR[ad].length, eski = dosya.getSheetByName(ad);
    if (eski) { // önceki sürümde olmayan sütunların başlığını tamamla
      if (ad === 'Satışlar' && !eski.getRange(1, en).getValues()[0][0]) eski.getRange(1, 1, 1, en).setValues([SAYFALAR[ad]]).setFontWeight('bold');
      return;
    }
    var s = dosya.insertSheet(ad);
    s.getRange(1, 1, 1, en).setValues([SAYFALAR[ad]]).setFontWeight('bold');
    s.setFrozenRows(1);
    if (ad === 'Menü') yaz_(ad, ORNEK_MENU);
    if (ad === 'Ayarlar') yaz_(ad, [
      ['Kasa', 'Kasa', kodUret_(), '', 'İşletme adı', 'Restoran'],
      ['Garson 1', 'Garson', kodUret_(), '', 'Para birimi', 'CFA'],
      ['Garson 2', 'Garson', kodUret_(), '', '', ''],
      ['Garson 3', 'Garson', kodUret_(), '', '', ''],
      ['Garson 4', 'Garson', kodUret_(), '', '', ''],
    ]);
  });
}
function kodUret_() {
  var harf = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // karışan 0/O ve 1/I yok
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid());
  return b.slice(0, 8).map(function (x) { return harf[x & 31]; }).join('');
}

/* ---- Okuma ve denetim ---- */
function kisi_(kod) {
  kod = String(kod || '').trim().toUpperCase();
  var r = kod.length >= 4 && oku_('Ayarlar').filter(function (x) {
    return String(x[2]).trim().toUpperCase() === kod && String(x[0]).trim();
  })[0];
  if (!r) hata_('Giriş kodu yanlış.', 'giris');
  return { ad: String(r[0]).trim(), rol: String(r[1]).trim().toLowerCase() === 'kasa' ? 'kasa' : 'garson' };
}
function ayarlar_() {
  var a = {};
  oku_('Ayarlar').forEach(function (r) { a[String(r[4]).trim()] = String(r[5]).trim(); });
  return { isletme: a['İşletme adı'] || 'Restoran', para: a['Para birimi'] || 'CFA' };
}
function menu_() {
  return oku_('Menü').filter(function (r) { return String(r[1]).trim() && r[2] !== '' && Number(r[2]) >= 0; })
    .map(function (r) {
      return { kategori: String(r[0]).trim() || 'Diğer', ad: String(r[1]).trim(), fiyat: Math.round(Number(r[2]) * 100) };
    });
}
function menuSira_(satirlar, u) {
  return satirlar.findIndex(function (r) {
    return (String(r[0]).trim() || 'Diğer') === String(u.kategori).trim() && String(r[1]).trim() === String(u.ad).trim();
  });
}
function acik_() {
  return oku_('Açık Masalar').filter(function (r) { return r[0] !== ''; }).map(function (r) {
    return { id: String(r[0]), masa: Number(r[1]), ad: String(r[2]), fiyat: Math.round(Number(r[3]) * 100),
      adet: Number(r[4]), notu: String(r[5]), garson: String(r[6]), zaman: new Date(r[7]).getTime() };
  });
}
function acikYaz_(satirlar) {
  yaz_('Açık Masalar', satirlar.map(function (x) {
    return [x.id, x.masa, x.ad, x.fiyat / 100, x.adet, x.notu, x.garson, new Date(x.zaman)];
  }));
}
function satislar_() {
  return oku_('Satışlar').filter(function (r) { return r[0] !== ''; }).map(function (r) {
    var t = new Date(r[1]);
    return { no: Number(r[0]), zaman: t.getTime(), gun: gun_(t), saat: gun_(t, 'HH:mm'), masa: Number(r[2]), toplam: Math.round(Number(r[3]) * 100),
      odeme: String(r[4]), garsonlar: String(r[5]), urunler: String(r[6]), iptal: String(r[7]) === 'İptal',
      musteri: String(r[8]), tl: Math.round(Number(r[9]) * 100) || 0 };
  });
}
function hareketler_() {
  return oku_('Veresiye Hareketleri').filter(function (r) { return r[0] !== ''; }).map(function (r) {
    var t = new Date(r[1]);
    return { no: Number(r[0]), zaman: t.getTime(), gun: gun_(t), saat: gun_(t, 'HH:mm'), musteri: String(r[2]), tur: String(r[3]),
      toplam: Math.round(Number(r[4]) * 100), odeme: String(r[5]), tl: Math.round(Number(r[6]) * 100) || 0,
      aciklama: String(r[7]), iptal: String(r[8]) === 'İptal' };
  });
}
// Müşteri başına borç: veresiye satışlar + elle yazılan borçlar - tahsilatlar
function veresiye_() {
  var m = {};
  var kayitlar = satislar_().filter(function (x) { return x.odeme === 'Veresiye'; }).concat(hareketler_())
    .filter(function (x) { return !x.iptal; }).sort(function (a, b) { return a.zaman - b.zaman; });
  kayitlar.forEach(function (x) {
    var a = anahtar_(x.musteri), k = m[a] = m[a] || { anahtar: a, ad: x.musteri, bakiye: 0, hareketler: [] };
    k.bakiye += x.tur === 'Tahsilat' ? -x.toplam : x.toplam;
    k.hareketler.unshift({ no: x.no, gun: x.gun, tur: x.tur || 'Satış', masa: x.masa, toplam: x.toplam, odeme: x.odeme, aciklama: x.aciklama || x.urunler || '' });
  });
  return Object.keys(m).map(function (a) { return m[a]; }).sort(function (a, b) { return b.bakiye - a.bakiye; });
}
// "Ahmet Yılmaz" ile " ahmet  yılmaz" aynı kişidir
function anahtar_(ad) { return '#' + ad.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr-TR'); }
function isim_(v, bosOlabilir) { return metin_(v, 'Müşteri adı', 60, bosOlabilir).replace(/\s+/g, ' '); }
function musteriler_() {
  var m = {};
  oku_('Masa Müşterileri').forEach(function (r) { if (r[0] !== '') m[Number(r[0])] = String(r[1]).trim(); });
  return m;
}
function musteriYaz_(masa, ad) {
  var m = musteriler_();
  if ((m[masa] || '') === ad) return;
  m[masa] = ad;
  yaz_('Masa Müşterileri', Object.keys(m).filter(function (k) { return m[k]; }).map(function (k) { return [Number(k), m[k]]; }));
}
function gelirTuru_(v) { if (GELIR_TURLERI.indexOf(v) < 0) hata_('Ödeme türünü seçin.'); }
function tl_(v) { return v.odeme === 'TR Kasa' && v.tl ? tutar_(v.tl) / 100 : ''; }
var DILIM_;
function gun_(t, bicim) {
  DILIM_ = DILIM_ || tablo_().getSpreadsheetTimeZone();
  return Utilities.formatDate(t, DILIM_, bicim || 'yyyy-MM-dd');
}
function masaNo_(v) {
  if (!Number.isInteger(v) || v < 1 || v > MASA_SAYISI) hata_('Masa bulunamadı.');
  return v;
}
function metin_(v, ad, max, bosOlabilir) {
  var s = typeof v === 'string' ? v.trim() : '';
  if (!s && !bosOlabilir) hata_(ad + ' boş olamaz.');
  if (s.length > max) hata_(ad + ' çok uzun.');
  return s;
}
function tutar_(v) {
  if (!Number.isInteger(v) || v < 0 || v > 10000000000) hata_('Geçerli bir fiyat yazın.');
  return v;
}
function hata_(mesaj, tur) {
  var e = new Error(mesaj);
  e.bilinen = true;
  e.tur = tur;
  throw e;
}
function kilitli_(is) {
  var k = LockService.getScriptLock();
  if (!k.tryLock(15000)) hata_('Sistem meşgul, tekrar deneyin.');
  try { return is(); } finally { k.releaseLock(); }
}
