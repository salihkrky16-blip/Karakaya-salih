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
  return HtmlService.createHtmlOutput(EKRAN_.join('\n'))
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

/* ---- Ekran (Index.html) ---- */
var EKRAN_ = [
  "<!DOCTYPE html>",
  "<html lang=\"tr\">",
  "<head>",
  "<meta charset=\"utf-8\">",
  "<style>",
  ":root{--ana:#17443b;--ana2:#22635a;--zemin:#eef2f0;--kart:#fff;--yazi:#17231f;--soluk:#5b6b65;--cizgi:#d5ded9;--dolu:#f2b134;--doluyazi:#3a2700;--tehlike:#b3261e}",
  "*{box-sizing:border-box;margin:0}",
  "body{font:16px/1.4 system-ui,-apple-system,\"Segoe UI\",Roboto,sans-serif;background:var(--zemin);color:var(--yazi);-webkit-tap-highlight-color:transparent}",
  "button,input,select{font:inherit;color:inherit}",
  "button{cursor:pointer;border:0;background:none;touch-action:manipulation}",
  ":focus-visible{outline:3px solid var(--dolu);outline-offset:2px}",
  "h1{font-size:20px}h2{font-size:18px}",
  ".sayi{font-variant-numeric:tabular-nums;white-space:nowrap}",
  ".soluk{color:var(--soluk);font-size:14px}",
  "header{position:sticky;top:0;z-index:5;background:var(--ana);color:#fff;padding:calc(10px + env(safe-area-inset-top)) 16px 10px;display:flex;align-items:center;gap:8px 16px;flex-wrap:wrap}",
  "header h1{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
  "header .kisi{font-size:14px;padding:8px 12px;border:1px solid #ffffff55;border-radius:8px}",
  "nav{display:flex;gap:4px;order:3;width:100%}",
  "nav button{flex:1;padding:10px 2px;font-size:14px;white-space:nowrap;border-radius:8px;font-weight:600;color:#d3e4de}",
  "nav button[aria-current=page]{background:#fff;color:var(--ana)}",
  "#mesgul{position:fixed;inset:0 0 auto;height:4px;z-index:9;background:var(--dolu);animation:nabiz .8s infinite alternate}",
  "@keyframes nabiz{from{opacity:.3}}",
  "body.mesgul main button{pointer-events:none}",
  ".sepet{position:sticky;bottom:0;margin:16px -16px 0;padding:8px 16px calc(12px + env(safe-area-inset-bottom));background:var(--kart);border-top:2px solid var(--ana)}",
  ".sepet .liste{max-height:30vh;overflow:auto}",
  ".sepet .satir{padding:6px 0}",
  ".sepet .dugme{width:100%;margin-top:8px}",
  "main{max-width:1100px;margin:auto;padding:16px 16px calc(24px + env(safe-area-inset-bottom))}",
  "#kopuk{background:var(--tehlike);color:#fff;text-align:center;padding:8px;font-weight:600}",
  ".dugme{padding:12px 18px;min-height:48px;border-radius:10px;font-weight:600;background:var(--kart);border:1px solid var(--cizgi)}",
  ".dugme.ana{background:var(--ana);color:#fff;border-color:var(--ana)}",
  ".dugme.tehlike{color:var(--tehlike)}",
  ".dugme:disabled{opacity:.5}",
  ".masalar{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}",
  ".masa{min-height:124px;padding:14px;border-radius:14px;text-align:left;display:flex;flex-direction:column;background:var(--kart);border:2px solid var(--cizgi)}",
  ".masa b{font-size:20px}",
  ".masa .alt{margin-top:auto}",
  ".masa .tutar{display:block;font-size:22px;font-weight:700}",
  ".masa.dolu{background:var(--dolu);border-color:var(--dolu);color:var(--doluyazi)}",
  ".masa.dolu .soluk{color:inherit}",
  ".ustsatir{display:flex;align-items:center;gap:12px;margin-bottom:14px;flex-wrap:wrap}",
  ".ustsatir h2{flex:1;white-space:nowrap}",
  ".ustsatir .dugme{max-width:100%;overflow-wrap:anywhere}",
  ".sekme{display:grid;grid-template-columns:1fr 1fr;background:#d9e2de;border-radius:10px;padding:4px;margin-bottom:14px}",
  ".sekme button{padding:11px;border-radius:7px;font-weight:600}",
  ".sekme button[aria-pressed=true]{background:#fff}",
  ".kategoriler{display:flex;gap:8px;overflow-x:auto;padding:3px 3px 12px}",
  ".kategoriler button{padding:10px 16px;border-radius:99px;background:var(--kart);border:1px solid var(--cizgi);white-space:nowrap;font-weight:600}",
  ".kategoriler button[aria-pressed=true]{background:var(--ana);color:#fff;border-color:var(--ana)}",
  ".urunler{display:grid;grid-template-columns:repeat(auto-fill,minmax(145px,1fr));gap:10px}",
  ".urun{position:relative;min-height:86px;padding:12px;text-align:left;border-radius:12px;background:var(--kart);border:1px solid var(--cizgi);display:flex;flex-direction:column;justify-content:space-between;gap:8px;font-weight:600;overflow-wrap:anywhere}",
  ".urun:active{background:#dcebe5}",
  ".urun .fiyat{font-weight:400;color:var(--soluk)}",
  ".urun .rozet{position:absolute;right:8px;bottom:8px;min-width:28px;padding:3px 7px;border-radius:99px;background:var(--dolu);color:var(--doluyazi);text-align:center;font-size:14px}",
  ".urun.serbest{border-style:dashed;background:none;border-color:var(--soluk);justify-content:center}",
  ".kutu{background:var(--kart);border:1px solid var(--cizgi);border-radius:14px;padding:4px 16px}",
  ".satir{display:flex;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid var(--cizgi)}",
  ".satir:last-child{border:0}",
  ".satir .bilgi{flex:1;min-width:0;overflow-wrap:anywhere}",
  ".satir .not{display:block;padding:4px 0;font-size:14px;color:var(--ana2);text-decoration:underline;text-align:left}",
  ".satir .not{display:inline-block;padding:8px 12px 8px 0}",
  ".satir .sil{color:var(--tehlike)}",
  ".odeme .veresiye{background:var(--kart);color:var(--ana);border-color:var(--ana)}",
  ".masa .musteri{font-weight:600;overflow-wrap:anywhere}",
  ".hareket{display:flex;gap:10px;align-items:center;padding:8px 0}",
  ".hareket .bilgi{flex:1;min-width:0;overflow-wrap:anywhere}",
  ".genis{width:100%;margin-bottom:14px}",
  ".adet{display:flex;align-items:center}",
  ".adet button{width:44px;height:44px;border-radius:10px;border:1px solid var(--cizgi);font-size:22px;line-height:1}",
  ".adet span{min-width:34px;text-align:center;font-weight:700}",
  ".toplam{display:flex;justify-content:space-between;align-items:baseline;padding:16px 0;font-size:18px;font-weight:700;border-top:2px solid var(--yazi)}",
  ".toplam .sayi{font-size:26px}",
  ".odeme{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding-bottom:14px}",
  ".bos{padding:28px 0;text-align:center;color:var(--soluk)}",
  ".gelir{background:var(--ana);color:#fff;border-radius:14px;padding:20px;margin-bottom:16px}",
  ".gelir .buyuk{font-size:38px;font-weight:700;line-height:1.2}",
  ".gelir .detay{display:flex;flex-wrap:wrap;gap:6px 28px;margin-top:12px;padding-top:12px;border-top:1px solid #ffffff40}",
  "input,select{width:100%;padding:12px;border:1px solid #9fafa8;border-radius:10px;background:#fff;min-height:48px}",
  "input[type=date]{width:auto}",
  "label{display:block;margin-top:14px;font-weight:600;font-size:14px}",
  "label input,label select{margin-top:4px;font-weight:400;font-size:16px}",
  "details{border-bottom:1px solid var(--cizgi);padding:12px 0}",
  "details:last-child{border:0}",
  "summary{cursor:pointer;display:flex;gap:12px;align-items:center}",
  "summary .bilgi{flex:1}",
  "details ul{padding:10px 0 10px 18px}",
  ".iptal summary b{text-decoration:line-through;color:var(--soluk)}",
  "dialog{margin:auto;width:min(92vw,420px);border:0;border-radius:16px;padding:20px;color:var(--yazi)}",
  "dialog::backdrop{background:#0c1f1a99}",
  "dialog .alt{display:flex;gap:10px;margin-top:20px}",
  "dialog .alt button{flex:1}",
  "dialog p{margin-top:8px}",
  ".hata{color:var(--tehlike);font-weight:600;min-height:22px;margin-top:10px}",
  "#bildirim{position:fixed;left:50%;bottom:calc(20px + env(safe-area-inset-bottom));transform:translateX(-50%);background:var(--yazi);color:#fff;padding:12px 18px;border-radius:10px;z-index:20;width:max-content;max-width:90vw}",
  ".giris{max-width:420px;margin:8vh auto 0}",
  ".giris h1{font-size:28px;margin-bottom:4px}",
  ".giris .dugme{width:100%;margin-top:14px}",
  ".giris input{text-transform:uppercase;letter-spacing:.1em}",
  "[hidden]{display:none!important}",
  "@media(min-width:760px){",
  "  nav{order:0;width:auto}nav button{padding:10px 16px;font-size:16px}header h1{flex:1}",
  "  .masalar{grid-template-columns:repeat(4,1fr);gap:16px}.masa{min-height:170px}",
  "  .siparis{display:grid;grid-template-columns:1fr 380px;gap:20px;align-items:start}",
  "  .siparis>*{display:block!important}.sepet{margin:16px 0 0;border:2px solid var(--ana);border-radius:14px}.sekme,.telefonda{display:none}",
  "  .adisyon{position:sticky;top:80px}",
  "}",
  "</style>",
  "</head>",
  "<body>",
  "<div id=\"mesgul\" hidden></div>",
  "<div id=\"kopuk\" role=\"alert\" hidden>Bağlantı koptu, yeniden deneniyor…</div>",
  "<div id=\"uygulama\"><main class=\"giris\"><h1>Açılıyor…</h1></main></div>",
  "<dialog id=\"pencere\"></dialog>",
  "<div id=\"bildirim\" role=\"status\" hidden></div>",
  "<script>",
  "'use strict';",
  "const $ = (s) => document.querySelector(s);",
  "const esc = (s) => String(s).replace(/[&<>\"']/g, (c) => `&#${c.charCodeAt(0)};`);",
  "// Bazı tarayıcılar gömülü sayfada kaydetmeye izin vermez; o zaman kod her açılışta sorulur.",
  "const kayit = {",
  "  al() { try { return localStorage.getItem('restoranKod') || ''; } catch { return ''; } },",
  "  yaz(v) { try { v ? localStorage.setItem('restoranKod', v) : localStorage.removeItem('restoranKod'); } catch { /* yok say */ } },",
  "};",
  "let kod = kayit.al();",
  "let D = null, ham = '';",
  "let veri = null, veriSayfa = '';   // kasa, veresiye ve TR kasa ekranlarının verisi",
  "const VERILI = ['kasa', 'veresiye', 'trKasa'];",
  "let sayfa = 'masalar', masa = null, sekme = 'urun', kategori = null, seciliGun = '';",
  "let mesgul = 0, zamanlayici = null;",
  "const sepetler = {};   // masa -> henüz gönderilmemiş ürünler",
  "const bekleyen = {};   // masa -> sonucu bilinmeyen gönderim (aynı işlem numarasıyla tekrar denenir)",
  "",
  "const para = (k) => (k / 100).toLocaleString('tr-TR', { minimumFractionDigits: k % 100 ? 2 : 0, maximumFractionDigits: 2 }) + ' ' + D.ayar.para;",
  "const lira = (k) => (k / 100).toLocaleString('tr-TR', { maximumFractionDigits: 2 }) + ' TL';",
  "const tarih = (g) => g.split('-').reverse().join('.');",
  "const islemNo = () => Date.now() + '-' + Math.random().toString(36).slice(2);",
  "const saat = (t) => new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });",
  "const toplam = (s) => s.reduce((t, x) => t + x.fiyat * x.adet, 0);",
  "const adet = (s) => s.reduce((t, x) => t + x.adet, 0);",
  "// \"1.250,50\", \"12,5\" ve \"12.50\" yazımlarını kuruşa çevirir",
  "function kurus(v) {",
  "  let s = v.trim().replace(/\\s/g, '');",
  "  if (s.includes(',')) s = s.replace(/\\./g, '').replace(',', '.');",
  "  else if (/^\\d{1,3}(\\.\\d{3})+$/.test(s)) s = s.replace(/\\./g, '');",
  "  return /^\\d+(\\.\\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : NaN;",
  "}",
  "",
  "function sunucu(is, veri) {",
  "  return new Promise((tamam, red) => google.script.run",
  "    .withSuccessHandler((s) => {",
  "      const j = JSON.parse(s);",
  "      if (!j.hata) return tamam(j.sonuc);",
  "      if (j.tur === 'giris' && D) { kayit.yaz(''); girisEkrani(); }",
  "      red(Object.assign(new Error(j.hata), { yanitGeldi: true, tur: j.tur }));",
  "    })",
  "    .withFailureHandler(() => red(new Error('Google\\'a ulaşılamadı. İnternet bağlantısını kontrol edin.')))",
  "    .istek(kod, is, veri || {}));",
  "}",
  "// Kullanıcının başlattığı işlem: üstte çizgi görünür, bitene kadar düğmeler kilitlenir.",
  "async function calis(fn) {",
  "  mesgul++; mesgulCiz();",
  "  try { return await fn(); } finally { mesgul--; mesgulCiz(); }",
  "}",
  "function mesgulCiz() { $('#mesgul').hidden = !mesgul; document.body.classList.toggle('mesgul', !!mesgul); }",
  "const degistir = (is, veri) => calis(async () => { await sunucu(is, veri); await yenile(true); });",
  "",
  "function bildir(m) {",
  "  const b = $('#bildirim');",
  "  b.textContent = m; b.hidden = false;",
  "  clearTimeout(zamanlayici);",
  "  zamanlayici = setTimeout(() => { b.hidden = true; }, 3500);",
  "}",
  "",
  "/* ---- Giriş ve yenileme ---- */",
  "function girisEkrani(hata = '') {",
  "  D = null; ham = '';",
  "  if ($('#pencere').open) $('#pencere').close();",
  "  $('#kopuk').hidden = true;",
  "  $('#uygulama').innerHTML = `<main class=\"giris\"><h1>Restoran</h1><p class=\"soluk\">Size verilen giriş kodunu yazın.</p>",
  "    <form id=\"girisForm\"><label>Giriş kodu<input name=\"kod\" autocomplete=\"off\" autocapitalize=\"characters\" required></label>",
  "    <div class=\"hata\" role=\"alert\">${esc(hata)}</div><button class=\"dugme ana\">Giriş yap</button></form></main>`;",
  "  $('#girisForm').onsubmit = (e) => {",
  "    e.preventDefault();",
  "    if (mesgul) return;",
  "    kod = new FormData(e.target).get('kod').trim();",
  "    calis(async () => {",
  "      try { sayfa = 'masalar'; masa = null; await yenile(true); kayit.yaz(kod); }",
  "      catch (h) { const y = $('#girisForm .hata'); if (y) y.textContent = h.message; }",
  "    });",
  "  };",
  "}",
  "let sira = 0;",
  "async function yenile(zorla) {",
  "  const n = ++sira;",
  "  const d = await sunucu('durum');",
  "  const yeniHam = JSON.stringify(d);",
  "  const degisti = yeniHam !== ham;",
  "  if (d.ben.rol !== 'kasa') sayfa = 'masalar';",
  "  const s = sayfa, al = VERILI.includes(s) && (degisti || zorla);",
  "  const k = al ? await sunucu(s, s === 'kasa' ? { gun: seciliGun } : {}) : null;",
  "  if (n !== sira) return; // daha yeni bir istek var",
  "  $('#kopuk').hidden = true;",
  "  D = d; ham = yeniHam;",
  "  if (al) { veri = k; veriSayfa = s; }",
  "  if (degisti || zorla) ciz();",
  "}",
  "async function dongu() {",
  "  if (D && !document.hidden && !mesgul) {",
  "    try { await yenile(); } catch (h) { if (D && !h.yanitGeldi) $('#kopuk').hidden = false; }",
  "  }",
  "  setTimeout(dongu, 4000);",
  "}",
  "document.addEventListener('visibilitychange', () => { if (D && !document.hidden && !mesgul) yenile().catch(() => {}); });",
  "",
  "/* ---- Ekranlar ---- */",
  "function ciz() {",
  "  if (VERILI.includes(sayfa) && veriSayfa !== sayfa) return;",
  "  const kasada = D.ben.rol === 'kasa';",
  "  const kaydir = $('.kategoriler')?.scrollLeft || 0;",
  "  const acik = [...document.querySelectorAll('details[open]')].map((x) => x.dataset.no);",
  "  const nav = [['masalar', 'Masalar'], ['kasa', 'Kasa'], ['veresiye', 'Veresiye'], ['trKasa', 'TR Kasa'], ['menu', 'Menü']];",
  "  $('#uygulama').innerHTML = `<header><h1>${esc(D.ayar.isletme)}</h1>",
  "    ${kasada ? `<nav>${nav.map(([k, a]) => `<button data-is=\"sayfa\" data-s=\"${k}\" ${sayfa === k ? 'aria-current=\"page\"' : ''}>${a}</button>`).join('')}</nav>` : ''}",
  "    <button class=\"kisi\" data-is=\"cikis\">${esc(D.ben.ad)} · Çıkış</button></header>",
  "    <main>${{ masalar: masa ? siparisEkrani : masaEkrani, kasa: kasaEkrani, veresiye: veresiyeEkrani, trKasa: trEkrani, menu: menuEkrani }[sayfa]()}</main>`;",
  "  if ($('.kategoriler')) $('.kategoriler').scrollLeft = kaydir;",
  "  for (const x of document.querySelectorAll('details')) x.open = acik.includes(x.dataset.no);",
  "}",
  "function masaEkrani() {",
  "  const dolu = D.masalar.filter((m) => m.satirlar.length).length;",
  "  return `<div class=\"ustsatir\"><h2>Masalar</h2><span class=\"soluk\">${dolu} dolu, ${D.masalar.length - dolu} boş</span></div>",
  "  <div class=\"masalar\">${D.masalar.map(({ no, musteri, satirlar: s }) => `<button class=\"masa ${s.length ? 'dolu' : ''}\" data-is=\"masa\" data-no=\"${no}\">",
  "    <b>Masa ${no}</b>${musteri ? `<span class=\"musteri\">${esc(musteri)}</span>` : ''}<span class=\"alt\">${s.length ? `<span class=\"tutar sayi\">${para(toplam(s))}</span><span class=\"soluk\">${adet(s)} ürün · ${saat(s[0].zaman)}</span>` : '<span class=\"soluk\">Boş</span>'}${sepetler[no]?.length ? `<br><b style=\"font-size:14px\">${adet(sepetler[no])} ürün gönderilmedi</b>` : ''}</span></button>`).join('')}</div>`;",
  "}",
  "function siparisEkrani() {",
  "  const s = D.masalar[masa - 1].satirlar, sepet = sepetler[masa] || [], bekle = bekleyen[masa];",
  "  const kat = [...new Set(D.urunler.map((u) => u.kategori))];",
  "  if (!kat.includes(kategori)) kategori = kat[0];",
  "  const sepette = (u) => adet(sepet.filter((x) => !x.serbest && x.ad === u.ad && x.kategori === u.kategori));",
  "  return `<div class=\"ustsatir\"><button class=\"dugme\" data-is=\"geri\">← Masalar</button><h2>Masa ${masa}</h2><button class=\"dugme\" data-is=\"musteri\">${esc(D.masalar[masa - 1].musteri) || '+ Müşteri adı'}</button></div>",
  "  <div class=\"sekme\"><button data-is=\"sekme\" data-s=\"urun\" aria-pressed=\"${sekme === 'urun'}\">Ürün ekle</button><button data-is=\"sekme\" data-s=\"adisyon\" aria-pressed=\"${sekme === 'adisyon'}\">Adisyon${s.length ? ` (${adet(s)})` : ''}</button></div>",
  "  <div class=\"siparis\"><section ${sekme === 'urun' ? '' : 'hidden'}>",
  "    <div class=\"kategoriler\">${kat.map((k) => `<button data-is=\"kategori\" data-k=\"${esc(k)}\" aria-pressed=\"${k === kategori}\">${esc(k)}</button>`).join('')}</div>",
  "    <div class=\"urunler\">${D.urunler.map((u, i) => (u.kategori !== kategori ? '' : `<button class=\"urun\" data-is=\"ekle\" data-i=\"${i}\" ${bekle ? 'disabled' : ''}>${esc(u.ad)}<span class=\"fiyat sayi\">${para(u.fiyat)}</span>${sepette(u) ? `<span class=\"rozet\">${sepette(u)}</span>` : ''}</button>`)).join('')}",
  "    <button class=\"urun serbest\" data-is=\"serbest\" ${bekle ? 'disabled' : ''}>Menüde olmayan ürün yaz</button></div>",
  "    ${sepet.length ? `<div class=\"sepet\"><div class=\"liste\">${sepet.map((x, i) => `<div class=\"satir\"><span class=\"bilgi\">${esc(x.ad)}</span><div class=\"adet\"><button data-is=\"sepetFark\" data-i=\"${i}\" data-f=\"-1\" aria-label=\"${esc(x.ad)} azalt\" ${bekle ? 'disabled' : ''}>−</button><span>${x.adet}</span><button data-is=\"sepetFark\" data-i=\"${i}\" data-f=\"1\" aria-label=\"${esc(x.ad)} artır\" ${bekle ? 'disabled' : ''}>+</button></div></div>`).join('')}</div>",
  "      <button class=\"dugme ana\" data-is=\"gonder\">${bekle ? 'Gönderilemedi, tekrar dene' : 'Masaya yaz' + ` · ${para(toplam(sepet))}`}</button></div>` : ''}</section>",
  "  <section class=\"adisyon\" ${sekme === 'adisyon' ? '' : 'hidden'}><div class=\"kutu\">",
  "    ${s.length ? s.map((x) => `<div class=\"satir\"><div class=\"bilgi\"><b>${esc(x.ad)}</b><div class=\"soluk sayi\">${para(x.fiyat * x.adet)} · ${esc(x.garson)}</div><button class=\"not\" data-is=\"not\" data-id=\"${esc(x.id)}\">${x.notu ? esc(x.notu) : 'Not ekle'}</button> <button class=\"not sil\" data-is=\"satirSil\" data-id=\"${esc(x.id)}\" aria-label=\"${esc(x.ad)} sil\">Sil</button></div>",
  "      <div class=\"adet\"><button data-is=\"fark\" data-id=\"${esc(x.id)}\" data-f=\"-1\" aria-label=\"${esc(x.ad)} azalt\">−</button><span>${x.adet}</span><button data-is=\"fark\" data-id=\"${esc(x.id)}\" data-f=\"1\" aria-label=\"${esc(x.ad)} artır\">+</button></div></div>`).join('')",
  "      + `<div class=\"toplam\"><span>Toplam</span><span class=\"sayi\">${para(toplam(s))}</span></div>`",
  "      + (D.ben.rol === 'kasa' ? '<div class=\"odeme\"><button class=\"dugme ana\" data-is=\"ode\" data-o=\"Nakit\">Nakit ödendi</button><button class=\"dugme ana\" data-is=\"ode\" data-o=\"Kart\">Kart ile ödendi</button><button class=\"dugme ana\" data-is=\"ode\" data-o=\"TR Kasa\">TR Kasa</button><button class=\"dugme veresiye\" data-is=\"ode\" data-o=\"Veresiye\">Veresiye</button></div><button class=\"dugme tehlike genis\" data-is=\"bosalt\">Masayı boşalt</button>' : '')",
  "      : '<p class=\"bos\">Masaya henüz sipariş yazılmadı.</p>'}",
  "    <button class=\"dugme genis telefonda\" data-is=\"sekme\" data-s=\"urun\">+ Ürün ekle</button>",
  "  </div></section></div>`;",
  "}",
  "function kasaEkrani() {",
  "  const g = veri.gunluk, acik = D.masalar.reduce((t, m) => t + toplam(m.satirlar), 0);",
  "  const baslik = (x) => [x.tur ? 'Tahsilat' : 'Masa ' + x.masa, x.iptal ? 'İptal edildi' : x.odeme, x.musteri].filter(Boolean).map(esc).join(' · ');",
  "  return `<div class=\"ustsatir\"><h2>Kasa</h2><input type=\"date\" id=\"gun\" aria-label=\"Gün\" value=\"${veri.gun}\" max=\"${veri.bugun}\"></div>",
  "  <div class=\"gelir\"><div>${veri.gun === veri.bugun ? 'Bugünkü gelir' : 'Günün geliri'}</div><div class=\"buyuk sayi\">${para(g.toplam)}</div>",
  "    <div class=\"detay\"><span>Nakit <b class=\"sayi\">${para(g.Nakit)}</b></span><span>Kart <b class=\"sayi\">${para(g.Kart)}</b></span><span>TR Kasa <b class=\"sayi\">${para(g['TR Kasa'])}${g.tl ? ` (${lira(g.tl)})` : ''}</b></span><span>Satış <b>${g.adet}</b></span><span>Ay toplamı <b class=\"sayi\">${para(veri.aylik)}</b></span></div></div>",
  "  ${g.veresiye ? `<p class=\"soluk\" style=\"margin-bottom:14px\">Veresiye verilen ${para(g.veresiye)}, tahsil edilene kadar gelire dahil değil.</p>` : ''}",
  "  ${acik ? `<p class=\"soluk\" style=\"margin-bottom:14px\">Açık masalarda ödenmemiş ${para(acik)} var, kasaya dahil değil.</p>` : ''}",
  "  <div class=\"kutu\">${veri.satislar.map((x) => `<details data-no=\"${x.tur ? 'h' : 's'}${x.no}\" class=\"${x.iptal ? 'iptal' : ''}\"><summary><span class=\"soluk\">${esc(x.saat)}</span><span class=\"bilgi\">${baslik(x)}</span><b class=\"sayi\">${para(x.toplam)}</b></summary>",
  "    ${x.tur ? `<p>Veresiye borcundan tahsil edildi.${x.aciklama ? ' ' + esc(x.aciklama) : ''}</p>` : `<ul>${x.urunler.split('\\n').map((u) => `<li>${esc(u)}</li>`).join('')}</ul><p class=\"soluk\">Sipariş alan: ${esc(x.garsonlar)}</p>`}",
  "    ${x.tl ? `<p class=\"soluk\">Alınan: ${lira(x.tl)}</p>` : ''}${x.iptal ? '' : `<br><button class=\"dugme tehlike\" data-is=\"${x.tur ? 'hareketIptal' : 'satisIptal'}\" data-no=\"${x.no}\">${x.tur ? 'Tahsilatı' : 'Satışı'} iptal et</button>`}</details>`).join('') || '<p class=\"bos\">Bu gün için kayıt yok.</p>'}</div>`;",
  "}",
  "function veresiyeEkrani() {",
  "  return `<div class=\"ustsatir\"><h2>Veresiye</h2><button class=\"dugme\" data-is=\"borcYaz\">Borç yaz</button></div>",
  "  <div class=\"gelir\"><div>Toplam alacak</div><div class=\"buyuk sayi\">${para(veri.toplam)}</div></div>",
  "  <div class=\"kutu\">${veri.musteriler.map((m, i) => `<details data-no=\"${esc(m.anahtar)}\"><summary><span class=\"bilgi\">${esc(m.ad)}</span><b class=\"sayi\">${para(m.bakiye)}</b></summary>",
  "    ${m.bakiye > 0 ? `<br><button class=\"dugme ana\" data-is=\"tahsilat\" data-i=\"${i}\">Tahsilat al</button>` : '<p class=\"soluk\">Fazla ödeme var.</p>'}",
  "    ${m.hareketler.map((h) => `<div class=\"hareket\"><span class=\"bilgi\">${{ Satış: 'Masa ' + h.masa, Borç: 'Borç', Tahsilat: 'Ödedi, ' + esc(h.odeme) }[h.tur]}<br><span class=\"soluk\">${tarih(h.gun)}${h.aciklama ? ' · ' + esc(h.aciklama).replace(/\\n/g, ', ') : ''}</span></span><span class=\"sayi\">${h.tur === 'Tahsilat' ? '−' : ''}${para(h.toplam)}</span>${h.tur === 'Borç' ? `<button class=\"dugme tehlike\" data-is=\"hareketIptal\" data-no=\"${h.no}\">Sil</button>` : ''}</div>`).join('')}</details>`).join('') || '<p class=\"bos\">Veresiye borcu olan müşteri yok.</p>'}</div>`;",
  "}",
  "function trEkrani() {",
  "  return `<div class=\"ustsatir\"><h2>TR Kasa</h2></div>",
  "  <div class=\"gelir\"><div>TR Kasa'ya giren toplam</div><div class=\"buyuk sayi\">${para(veri.toplam)}</div>",
  "    <div class=\"detay\"><span>TL olarak <b class=\"sayi\">${lira(veri.tl)}</b></span><span>Kayıt <b>${veri.adet}</b></span></div></div>",
  "  ${veri.tlsiz ? `<p class=\"soluk\" style=\"margin-bottom:14px\">${veri.tlsiz} kayıtta TL tutarı yazılmamış, TL toplamına dahil değil.</p>` : ''}",
  "  <div class=\"kutu\">${veri.liste.map((x) => `<div class=\"satir\"><span class=\"bilgi\">${x.tur ? 'Tahsilat' : 'Masa ' + x.masa}${x.musteri ? ' · ' + esc(x.musteri) : ''}<br><span class=\"soluk\">${tarih(x.gun)} ${esc(x.saat)}</span></span><span style=\"text-align:right\"><b class=\"sayi\">${para(x.toplam)}</b>${x.tl ? `<br><span class=\"soluk sayi\">${lira(x.tl)}</span>` : ''}</span></div>`).join('') || '<p class=\"bos\">TR Kasa\\'ya henüz para girmedi.</p>'}</div>`;",
  "}",
  "function menuEkrani() {",
  "  const kat = [...new Set(D.urunler.map((u) => u.kategori))];",
  "  return `<div class=\"ustsatir\"><h2>Menü</h2><button class=\"dugme ana\" data-is=\"urunDuzenle\">Ürün ekle</button></div>",
  "  ${kat.map((k) => `<h2 style=\"margin:18px 0 8px\">${esc(k)}</h2><div class=\"kutu\">${D.urunler.map((u, i) => (u.kategori !== k ? '' : `<div class=\"satir\"><span class=\"bilgi\">${esc(u.ad)}</span><b class=\"sayi\">${para(u.fiyat)}</b><button class=\"dugme\" data-is=\"urunDuzenle\" data-i=\"${i}\">Düzenle</button></div>`)).join('')}</div>`).join('') || '<p class=\"bos\">Menüde ürün yok.</p>'}`;",
  "}",
  "",
  "/* ---- Pencere: form veya onay ---- */",
  "function pencere({ baslik, icerik = '', tamam = 'Kaydet', tehlike = false, ek = '', gonder }) {",
  "  const p = $('#pencere');",
  "  p.innerHTML = `<form><h2>${esc(baslik)}</h2>${icerik}<div class=\"hata\" role=\"alert\"></div>",
  "    <div class=\"alt\"><button type=\"button\" class=\"dugme\" data-is=\"kapat\">Vazgeç</button><button class=\"dugme ${tehlike ? 'tehlike' : 'ana'}\" data-tamam>${esc(tamam)}</button></div>${ek}</form>`;",
  "  const form = p.querySelector('form');",
  "  form.onsubmit = async (e) => {",
  "    e.preventDefault();",
  "    const b = p.querySelector('[data-tamam]');",
  "    if (b.disabled) return;",
  "    b.disabled = true; b.textContent = 'Bekleyin…';",
  "    try { await gonder(Object.fromEntries(new FormData(form))); if (form.isConnected) p.close(); }",
  "    catch (h) {",
  "      p.querySelector('.hata').textContent = h.message; b.disabled = false; b.textContent = tamam;",
  "      if (D) yenile().catch(() => {});",
  "    }",
  "  };",
  "  if (!p.open) p.showModal();",
  "  p.querySelector('input')?.focus();",
  "}",
  "const alan = (ad, etiket, deger = '', ek = '') => `<label>${etiket}<input name=\"${ad}\" value=\"${esc(deger)}\" autocomplete=\"off\" ${ek}></label>`;",
  "const fiyatOku = (v) => { const k = kurus(v); if (Number.isNaN(k)) throw new Error('Geçerli bir fiyat yazın.'); return k; };",
  "const TL_ALANI = alan('tl', 'Alınan TL (isteğe bağlı)', '', 'inputmode=\"decimal\"');",
  "const tlOku = (f) => (f.tl?.trim() ? fiyatOku(f.tl) : 0);",
  "const fiyatYaz = (k) => (k / 100).toFixed(k % 100 ? 2 : 0).replace('.', ',');",
  "",
  "/* ---- İşlemler ---- */",
  "function sepeteEkle(no, u) {",
  "  const s = sepetler[no] ||= [];",
  "  const ayni = s.find((x) => x.ad === u.ad && x.kategori === u.kategori && x.fiyat === u.fiyat);",
  "  if (ayni) ayni.adet++; else s.push({ ...u, adet: 1 });",
  "  ciz();",
  "}",
  "const isler = {",
  "  cikis: () => { kod = ''; kayit.yaz(''); for (const o of [sepetler, bekleyen]) for (const k in o) delete o[k]; girisEkrani(); },",
  "  sayfa: ({ s }) => calis(async () => {",
  "    const onceki = sayfa;",
  "    sayfa = s; masa = null; seciliGun = ''; scrollTo(0, 0);",
  "    if (!VERILI.includes(s)) return ciz();",
  "    try { await yenile(true); } catch (h) { sayfa = onceki; throw h; }",
  "  }),",
  "  masa: ({ no }) => { masa = Number(no); sekme = D.ben.rol === 'kasa' && D.masalar[masa - 1].satirlar.length ? 'adisyon' : 'urun'; ciz(); scrollTo(0, 0); },",
  "  geri: () => { masa = null; ciz(); },",
  "  sekme: ({ s }) => { sekme = s; ciz(); },",
  "  kategori: ({ k }) => { kategori = k; ciz(); },",
  "  ekle: ({ i }) => sepeteEkle(masa, D.urunler[i]),",
  "  sepetFark: ({ i, f }) => {",
  "    const s = sepetler[masa];",
  "    s[i].adet += Number(f);",
  "    if (s[i].adet < 1) s.splice(i, 1);",
  "    ciz();",
  "  },",
  "  serbest: () => {",
  "    const no = masa;",
  "    pencere({",
  "      baslik: `Masa ${no}: ürün yaz`, tamam: 'Ekle',",
  "      icerik: alan('ad', 'Ürün adı', '', 'required maxlength=\"60\"') + alan('fiyat', `Fiyat (${esc(D.ayar.para)})`, '', 'required inputmode=\"decimal\"'),",
  "      gonder: (f) => sepeteEkle(no, { ad: f.ad.trim(), fiyat: fiyatOku(f.fiyat), serbest: true }),",
  "    });",
  "  },",
  "  gonder: () => {",
  "    const no = masa;",
  "    bekleyen[no] ||= { masa: no, islem: islemNo(), urunler: sepetler[no] };",
  "    return calis(async () => {",
  "      try { await sunucu('siparis', bekleyen[no]); }",
  "      catch (h) {",
  "        if (h.yanitGeldi) delete bekleyen[no]; // sunucu reddetti, sepet düzeltilebilir",
  "        if (D) ciz();",
  "        throw h;",
  "      }",
  "      delete bekleyen[no]; delete sepetler[no];",
  "      if (masa === no) sekme = 'adisyon';",
  "      bildir(`Masa ${no} siparişi yazıldı.`);",
  "      await yenile(true);",
  "    });",
  "  },",
  "  fark: ({ id, f }) => degistir('satir', { id, fark: Number(f) }),",
  "  not: ({ id }) => {",
  "    const x = D.masalar[masa - 1].satirlar.find((y) => y.id === id);",
  "    pencere({ baslik: x.ad, icerik: alan('notu', 'Not (örneğin: soğansız)', x.notu, 'maxlength=\"120\"'), gonder: (f) => degistir('satir', { id, notu: f.notu }) });",
  "  },",
  "  satirSil: ({ id }) => {",
  "    const x = D.masalar[masa - 1].satirlar.find((y) => y.id === id);",
  "    pencere({",
  "      baslik: `${x.adet} × ${x.ad} silinsin mi?`, tamam: 'Sil', tehlike: true,",
  "      icerik: `<p>Masa ${masa} hesabından <b class=\"sayi\">${para(x.fiyat * x.adet)}</b> düşer.</p>`, gonder: () => degistir('satir', { id, sil: true }),",
  "    });",
  "  },",
  "  bosalt: () => {",
  "    const no = masa, t = toplam(D.masalar[no - 1].satirlar);",
  "    pencere({",
  "      baslik: `Masa ${no} boşaltılsın mı?`, tamam: 'Masayı boşalt', tehlike: true,",
  "      icerik: `<p><b class=\"sayi\">${para(t)}</b> tutarındaki sipariş silinir ve <b>kasaya girmez</b>. Bu işlem geri alınamaz.</p>`,",
  "      gonder: () => degistir('bosalt', { masa: no, toplam: t }),",
  "    });",
  "  },",
  "  musteri: () => {",
  "    const no = masa;",
  "    pencere({",
  "      baslik: `Masa ${no} müşterisi`, icerik: alan('ad', 'Müşteri adı (boş bırakılabilir)', D.masalar[no - 1].musteri, 'maxlength=\"60\"'),",
  "      gonder: (f) => degistir('musteri', { masa: no, ad: f.ad }),",
  "    });",
  "  },",
  "  ode: async ({ o }) => {",
  "    const no = masa, { satirlar, musteri } = D.masalar[no - 1], t = toplam(satirlar), veresiye = o === 'Veresiye';",
  "    if (sepetler[no]?.length) return bildir('Önce bekleyen ürünleri masaya yazın veya silin.');",
  "    const borclular = veresiye ? (await calis(() => sunucu('veresiye'))).musteriler : [];",
  "    pencere({",
  "      baslik: `Masa ${no} hesabını kapat`, tamam: veresiye ? 'Veresiye yaz' : 'Ödemeyi al',",
  "      icerik: `<p>${o}: <b class=\"sayi\">${para(t)}</b></p><p class=\"soluk\">${veresiye ? 'Müşterinin borcuna yazılır ve masa boşalır. Ödeyince kasaya girer.' : 'Tutar kasaya girer ve masa boşalır.'}</p>`",
  "        + (veresiye ? alan('musteri', 'Müşteri adı', musteri, 'required maxlength=\"60\" list=\"borclular\"') + `<datalist id=\"borclular\">${borclular.map((m) => `<option value=\"${esc(m.ad)}\">`).join('')}</datalist>` : '')",
  "        + (o === 'TR Kasa' ? TL_ALANI : ''),",
  "      gonder: (f) => {",
  "        const tl = tlOku(f);",
  "        return calis(async () => {",
  "          await sunucu('ode', { masa: no, odeme: o, toplam: t, musteri: f.musteri, tl });",
  "          masa = null; bildir(veresiye ? `Masa ${no} kapandı, ${para(t)} veresiye yazıldı.` : `Masa ${no} kapandı, ${para(t)} kasaya girdi.`);",
  "          await yenile(true);",
  "        });",
  "      },",
  "    });",
  "  },",
  "  tahsilat: ({ i }) => {",
  "    const m = veri.musteriler[i], islem = islemNo();",
  "    pencere({",
  "      baslik: `${m.ad}: tahsilat`, tamam: 'Tahsil et',",
  "      icerik: `<p>Kalan borç: <b class=\"sayi\">${para(m.bakiye)}</b></p>` + alan('tutar', `Alınan tutar (${esc(D.ayar.para)})`, fiyatYaz(m.bakiye), 'required inputmode=\"decimal\"')",
  "        + '<label>Ödeme<select name=\"odeme\"><option>Nakit</option><option>Kart</option><option>TR Kasa</option></select></label>' + TL_ALANI.replace('<label', '<label hidden'),",
  "      gonder: (f) => degistir('hareket', { islem, tur: 'Tahsilat', musteri: m.ad, tutar: fiyatOku(f.tutar), odeme: f.odeme, tl: f.odeme === 'TR Kasa' ? tlOku(f) : 0 }),",
  "    });",
  "  },",
  "  borcYaz: () => {",
  "    const islem = islemNo();",
  "    pencere({",
  "      baslik: 'Borç yaz', icerik: '<p class=\"soluk\">Eski defterdeki borçları buradan girebilirsiniz.</p>' + alan('musteri', 'Müşteri adı', '', 'required maxlength=\"60\" list=\"borclular\"')",
  "        + `<datalist id=\"borclular\">${veri.musteriler.map((m) => `<option value=\"${esc(m.ad)}\">`).join('')}</datalist>`",
  "        + alan('tutar', `Tutar (${esc(D.ayar.para)})`, '', 'required inputmode=\"decimal\"') + alan('aciklama', 'Açıklama (isteğe bağlı)', '', 'maxlength=\"120\"'),",
  "      gonder: (f) => degistir('hareket', { islem, tur: 'Borç', musteri: f.musteri, tutar: fiyatOku(f.tutar), aciklama: f.aciklama }),",
  "    });",
  "  },",
  "  hareketIptal: ({ no }) => pencere({",
  "    baslik: 'Kayıt iptal edilsin mi?', tamam: 'İptal et', tehlike: true,",
  "    icerik: '<p>Müşterinin borcu buna göre yeniden hesaplanır.</p>', gonder: () => degistir('hareketIptal', { no: Number(no) }),",
  "  }),",
  "  satisIptal: ({ no }) => pencere({",
  "    baslik: 'Satış iptal edilsin mi?', tamam: 'Satışı iptal et', tehlike: true,",
  "    icerik: '<p>Tutar kasadan, veresiyeyse müşterinin borcundan düşer.</p>', gonder: () => degistir('satisIptal', { no: Number(no) }),",
  "  }),",
  "  urunDuzenle: ({ i }) => {",
  "    const u = i === undefined ? null : D.urunler[i];",
  "    pencere({",
  "      baslik: u ? 'Ürünü düzenle' : 'Yeni ürün',",
  "      icerik: alan('ad', 'Ürün adı', u?.ad, 'required maxlength=\"60\"') + alan('fiyat', `Fiyat (${esc(D.ayar.para)})`, u ? fiyatYaz(u.fiyat) : '', 'required inputmode=\"decimal\"')",
  "        + alan('kategori', 'Kategori', u?.kategori, 'required maxlength=\"40\" list=\"katlar\"')",
  "        + `<datalist id=\"katlar\">${[...new Set(D.urunler.map((x) => x.kategori))].map((k) => `<option value=\"${esc(k)}\">`).join('')}</datalist>`,",
  "      ek: u ? `<br><button type=\"button\" class=\"dugme tehlike\" data-is=\"urunSil\" data-i=\"${i}\">Menüden sil</button>` : '',",
  "      gonder: (f) => degistir('urun', { eski: u, ad: f.ad, kategori: f.kategori, fiyat: fiyatOku(f.fiyat) }),",
  "    });",
  "  },",
  "  urunSil: ({ i }) => {",
  "    const { ad, kategori: k } = D.urunler[i];",
  "    pencere({",
  "      baslik: `${ad} menüden silinsin mi?`, tamam: 'Sil', tehlike: true,",
  "      icerik: '<p>Açık masalar ve geçmiş satışlar etkilenmez.</p>', gonder: () => degistir('urunSil', { ad, kategori: k }),",
  "    });",
  "  },",
  "  kapat: () => $('#pencere').close(),",
  "};",
  "document.addEventListener('click', async (e) => {",
  "  const b = e.target.closest('[data-is]');",
  "  if (!b) return;",
  "  try { await isler[b.dataset.is](b.dataset); }",
  "  catch (h) { bildir(h.message); }",
  "});",
  "document.addEventListener('change', (e) => {",
  "  if (e.target.name === 'odeme') e.target.form.querySelector('[name=tl]').parentElement.hidden = e.target.value !== 'TR Kasa';",
  "  if (e.target.id === 'gun') { seciliGun = e.target.value; calis(() => yenile(true)).catch((h) => bildir(h.message)); }",
  "});",
  "",
  "(async () => {",
  "  if (!kod) girisEkrani();",
  "  else await calis(() => yenile(true)).catch((h) => girisEkrani(h.message));",
  "  dongu();",
  "})();",
  "</script>",
  "</body>",
  "</html>",
  "",
];
