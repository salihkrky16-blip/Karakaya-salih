# Restoran (Google E-Tablo sürümü)

8 masa, sipariş alan garsonlar ve bir kasa. Kayıtlar Google E-Tablo'da durur, uygulama telefondan
bir bağlantıyla açılır, herkes kendi giriş koduyla girer. İnternet gerekir.

## Kurulum (bir kez, bilgisayarda)

1. Uygulamanın sahibi olacak Google hesabıyla https://sheets.new adresini açın, tabloya "Restoran" adını verin.
2. **Uzantılar → Apps Komut Dosyası**'na girin.
   Bu menü hata verirse 1. ve 2. adım yerine https://script.new adresini açın; tablo "Restoran Kayıtları" adıyla kendiliğinden oluşur.
3. `Kod.gs` içindeki her şeyi silip bu klasördeki `Restoran-tek-dosya.gs` içeriğini yapıştırın.
4. Kaydedin (Ctrl+S).
5. **Dağıt → Yeni dağıtım → Web uygulaması**. "Şu kullanıcı olarak yürüt": **Ben**. "Erişimi olanlar": **Herkes**.
6. **Dağıt** deyip izin verin. "Google bu uygulamayı doğrulamadı" çıkarsa **Gelişmiş → Restoran'a git**.
7. Verilen `/exec` ile biten bağlantıyı bir kez açın. Tabloda Menü, Açık Masalar, Satışlar ve Ayarlar sayfaları oluşur.

Giriş kodları tablodaki **Ayarlar** sayfasındadır. Bağlantıyı ve kodunu her kişiye gönderin.

## Ödeme türleri

- **Nakit, Kart, TR Kasa:** hemen gelire girer. TR Kasa'da alınan TL ayrıca yazılabilir.
- **Veresiye:** müşteri adı gerekir. Borç Veresiye ekranında görünür, tahsil edildiği gün gelire girer.

## Yönetim

- **Personel:** Ayarlar sayfasında isim ve kod değiştirilir, yeni satırla kişi eklenir. Görev `Kasa` veya `Garson` olur.
- **İşletme adı ve para birimi:** Aynı sayfanın sağ tarafında.
- **Menü:** Uygulamada kasa girişiyle ya da tabloda. Gelen menü ve fiyatlar örnektir.
- **Açık Masalar**, **Satışlar**, **Masa Müşterileri** ve **Veresiye Hareketleri** sayfalarını elle değiştirmeyin; sayfa ve sütun adlarını koruyun.
- Tabloyu garsonlarla paylaşmayın, giriş kodları içindedir.
- Kod değişirse: **Dağıt → Dağıtımları yönet → Düzenle → Yeni sürüm**. Bağlantı aynı kalır.

Uygulama mali fiş kesmez.

`Restoran-tek-dosya.gs`, `Kod.gs` ile `Index.html`'den `node birlestir.js` ile üretilir; elle değiştirmeyin.
