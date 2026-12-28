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


## Taksit başlangıçlarını inceleme (v6)

Ayarlar → Taksit Başlangıçlarını İncele yolunu izleyin. Analiz ekranı da
başlangıcı belirsiz taksitli gider planları olduğunda inceleme bağlantısını gösterir.
Eski planlarda oluşturma zamanı eşleşiyorsa mevcut başlangıç korunur; kanıt
bulunamazsa 1. taksitten hesaplanmaya devam edilir.

Planı seçip ekstreye göre başlangıç numarasını doğrulayın. Önizleme kalan
tutarı ve taksit sayısını gösterir. Somut ödeme veya açık kayıt atlanamaz.
Onay kutusuyla birlikte Kaydet seçildiğinde yalnız planın startIndex alanı
yazılır. Önizleme açmak, vazgeçmek veya v6'ya güncellemek hiçbir planı değiştirmez.
Ödeme geçmişi, vade tarihleri ve IndexedDB şeması korunur.

v6, çevrimdışı kullanım için HTML ve modülleri aynı önbellek sürümünde tutar.
Yeni sürüm hazır olduğunda uygulamadaki Yenile düğmesini kullanın.

## Ödeme bildirimleri (isteğe bağlı)

Vade tarihinden bir gün önce ve vade günü Türkiye saatiyle 10.00 ve 22.00'de
genel ödeme hatırlatmaları. Yalnızca açık giderler için plan yapılır.
Bildirimler o saat için tekilleştirilir. Ayarlar → Ödeme Bildirimleri üzerinden
açma/kapatma ve test yapılabilir. Kapalı uygulamada gönderim için ayrı Cloudflare
Worker kurulumu gerekir: [bildirim servisi kurulumu](reminder-worker/README.md).
Sunucuya ödeme başlığı, tutarı veya finansal yedek gönderilmez.
