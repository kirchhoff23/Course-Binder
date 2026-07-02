# CourseBinder

CourseBinder, PDF tabanli ders calisma duzenini yerel olarak yoneten bir Electron uygulamasidir. Dersler, PDF'ler, flag'ler, cozumler, Review List, Soru Ekrani, Calisma Plani, Sinav Modu ve Dosya Kutuphanesi ayni veritabani uzerinden birlikte calisir.

## Calistirma

Gelistirme:

```bash
npm install
npm run dev
```

Sadece arayuz:

```bash
npm run dev:web
```

Build alip Electron ile acmak icin:

```bash
npm run build
npm start
```

## Veri Konumlari

Uygulama veritabani Electron `userData` klasoru altinda tutulur:

- Linux: `~/.config/CourseBinder/coursebinder.sqlite`
- Windows: `%APPDATA%\\CourseBinder\\coursebinder.sqlite`

Uygulama icine kopyalanan PDF'ler su klasorde tutulur:

- Linux: `~/.config/CourseBinder/pdfs`
- Windows: `%APPDATA%\\CourseBinder\\pdfs`

Ek klasorler:

- Ses notlari: `audio-notes`
- Sinav formulary dosyalari: `exam-formularies`

Not:
Orijinal kaynak PDF'ler degistirilmez. Uygulama yalnizca kendi kopyalarini ve veritabanindaki metaveriyi kullanir.

## Mevcut Ozellikler

- Ders olusturma ve ders ayarlari
- Sinav tarihi ve geri sayim
- PDF yukleme ve PDF goruntuleme
- PDF uzerinden bolge secip flag olusturma
- Kirpilmis gercek onizleme gorselleri
- Review List ve filtreleme
- Soru Ekrani / Question Workspace
- Coklu cozum ve cozum notlari
- Calisma Plani ve to-do listesi
- Sinav Modu
- Dosya Kutuphanesi, yeniden baglama, portable export/import

## Dosya Kutuphanesi ve Yeniden Baglama

`Dosya Kutuphanesi` ekrani, PDF dosyalari farkli bir bilgisayarda farkli mutlak yollarda olsa bile ayni veriyi tekrar kullanabilmek icin eklendi.

Mantik su sekilde calisir:

1. Kayitli `stored_file_path` varsa ve dosya mevcutsa bu yol kullanilir.
2. Aksi halde `Kaynak PDF klasoru` altinda ayni `original_file_name` aranir.
3. Dosya bulunursa belge bu yola yeniden baglanir.
4. Bulunamazsa belge `Eksik` olarak gosterilir.

Bu cozum su alanlarin ayni veritabaniyla acilabilmesini hedefler:

- PDF viewer
- kirpilmis onizlemeler
- Review List
- Soru Ekrani
- Sinav Modu
- Formulary PDF'leri

## Portable Paylasim Akisi

Arkadasinla paylasmak icin tam mutlak yol degil, tasinabilir bir klasor paketi kullanilir.

`Paylasim paketi olustur` islemi su yapida bir klasor uretir:

- `coursebinder.sqlite`
- `manifest.json`
- `required-files.txt`
- `missing-files.txt`
- `PDFs/`

Bu klasoru baska bir bilgisayara kopyalayip uygulamada `Paylasim paketini ice aktar` diyebilirsin. Import sonrasi uygulama:

- veritabanini aktif hale getirir
- paket icindeki `PDFs` klasorunu kaynak PDF klasoru olarak ayarlar
- dosyalari ayni isimle yeniden baglamaya calisir

Bu sayede sadece `~/.config/...` gibi dahili yollar gosterilmez; gercekten kopyalanabilir bir paylasim klasoru uretilir.

## Sinav Modu

Sinav Modu ders bazlidir ve normal calisma ekranlarindan ayridir.

- Sinav olusturulabilir
- Soruya birden fazla PDF bolgesi eklenebilir
- Mevcut flag'lerden soru eklenebilir
- Formulary baglanabilir
- Sinav sirasinda cozumler kilitli kalir
- Sinav bitince cozum inceleme acilir

## Stabilizasyon Notlari

Son guncellemelerde su alanlara ek koruma eklendi:

- eksik PDF durumunda net hata karti
- temel islemler icin toast basari/hata mesajlari
- File Library export/import/relink yuklenme durumlari
- Review List, Study Planner, Soru Ekrani ve Sinav Modu icin yuklenme durumlari
- gecersiz butonlari devre disi birakma
- bazi silme islemleri icin onay pencereleri

## Bilinen Sinirlar

- Tam otomatik export/import sihirbazi yok; akış Dosya Kutuphanesi ekranindan manuel baslatilir.
- Bazi eski arayuz metinlerinde Turkce karakter yerine ASCII kullanimi devam ediyor.
- Sinav duzenleme ekrani MVP seviyesinde; kapsamli toplu yeniden siralama ve gelismis sinav kurallari sinirli.
- PDF onizleme ve render performansi buyuk dosyalarda makineye gore degisebilir.

## Dogrulama Kontrolu

Kod tarafinda su akislar icin guvenli stabilizasyon hedeflendi:

- ders olusturma
- PDF yukleme
- bolge secip flag olusturma
- Review List'te gorme
- Soru Ekrani acma
- cozum kaydetme
- calisma plani girisi
- sinav olusturma ve soru ekleme
- Dosya Kutuphanesi acma
- export/import/relink akisi

Not:
Bu turda agir yeniden yapi kurulmadi, veritabani silinmedi, mevcut kayitlar degistirilmedi ve degisiklikler kucuk/orta capli stabilizasyon ile sinirli tutuldu.
