# ONERFINANS

Tamamen yerel, sunucusuz ve çevrimdışı öncelikli (offline-first) kişisel gelir, gider ve ödeme takip PWA uygulaması.

## Özellikler
- **Tamamen Yerel Veri:** Tüm kayıtlar yalnızca cihazın kendi `IndexedDB` deposunda (`onerfinans_db`) tutulur. Sunucu, kota veya abonelik yoktur.
- **Sıfır Kişisel Veri İlkesi:** Depoda hiçbir kişisel finans verisi yer almaz; uygulama boş şablon olarak yayınlanır.
- **Özel Bütçe Dönemi:** Varsayılan dönem başlangıcı ayın **15'i** (`15 Ara '26 - 14 Oca '27`). Ayarlardan 1–28 arasında değiştirilebilir.
- **Akıllı Tekrarlama:** Tek seferlik (`1/1`), taksitli (`3/9`) ve süresiz tekrarlayan (`12/∞`) kayıtlar. Kısa aylarda (Şubat 28/29 vb.) tarih otomatik kenetlenir.
- **Değişken Tutar:** Kredi kartı/KMH gibi tutarı her ay değişen ödemeler için "Her ay tutarı değişir" desteği ve kapsamlı düzenleme/silme (`Yalnızca bu dönem`, `Bu ve sonrakiler`, `Tüm seri`).
- **3 Görünüm Modu:** Duruma göre (Gecikmiş / Bugün-Yaklaşan / Gelecek / Ödenen), Kategorilere göre ve Takvim.
- **Gizlilik Modu:** Üst bardaki göz ikonuyla tüm tutarları anında maskeleme.
- **Sade Analiz:** Gelir / Gider / Kalan özeti, Ödeme Durumu (%), Kategori Dağılımı ve son 6/12 dönem SVG Aylık Trend grafiği.
- **Yedekleme ve Aktarım:** Tek dokunuşla JSON yedek alma/yükleme, Excel uyumlu (UTF-8 BOM `;`) CSV dışa aktarma ve Ödedim mi CSV içe aktarma.

## Yerel Çalıştırma

```powershell
py -3 -m http.server 8088 --directory C:\Users\Oner\Desktop\apps\onerfinans
```

Tarayıcıda `http://127.0.0.1:8088/` adresini açın.

## Testler

```powershell
cd C:\Users\Oner\Desktop\apps\onerfinans
node --test tests\*.test.mjs
```

## GitHub Pages Yayını

Tüm dosya yolları göreli (`./...`) olarak yapılandırıldığı için `https://<kullanici>.github.io/onerfinans/` altında doğrudan çalışır.
1. GitHub'da boş `onerfinans` deposunu oluşturun.
2. `git remote add origin https://github.com/<kullanici>/onerfinans.git`
3. `git push -u origin main`
4. Repo **Settings → Pages** altında **Deploy from a branch** → `main` / `/ (root)` seçin.
