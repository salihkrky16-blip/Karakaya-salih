# Restoran: adisyon ve kasa

8 masa, 1 kasa ve 4 garson için basit bir uygulama. Program kasadaki bilgisayarda çalışır,
garsonlar aynı Wi-Fi ağındaki telefonlarının tarayıcısından bağlanır. Kurulduktan sonra
internet gerekmez.

## Kurulum

1. Kasadaki bilgisayara https://nodejs.org adresinden **LTS** sürümünü kurun.
2. Bu `restoran` klasörünü bilgisayara indirin.
3. Windows'ta `baslat.bat`, Mac'te `baslat.command` dosyasına çift tıklayın.
4. Açılan pencerede yazan "Telefonlarda" adresini garsonların telefonunda açın.
   Windows güvenlik duvarı sorarsa **özel ağlar** için izin verin.

Pencere açık kaldığı sürece uygulama çalışır.

## İlk şifreler

| Kişi | Şifre |
| --- | --- |
| Kasa | 1234 |
| Garson 1, 2, 3, 4 | 1111, 2222, 3333, 4444 |

Kullanmaya başlamadan önce **Ayarlar** ekranından değiştirin.

## Kullanım

- **Garson:** masayı seçer, ürünlere dokunarak ekler. Menüde olmayan ürünü adı ve fiyatıyla yazabilir.
- **Kasa:** masayı açar, "Nakit ödendi" veya "Kart ile ödendi" ile hesabı kapatır. Tutar kasaya girer, masa boşalır.
- **Kasa ekranı:** seçilen günün nakit, kart ve toplam geliri, ayın toplamı ve satış listesi.
- **Menü:** ürün ve fiyatlar. Gelen menü örnektir, kendi ürünlerinizle değiştirin.

Uygulama mali fiş kesmez, yazarkasanın yerine geçmez.

## Yedek

Bütün kayıtlar `veri` klasöründedir. Uygulamayı kapatıp bu klasörü kopyalamak yeterlidir.
