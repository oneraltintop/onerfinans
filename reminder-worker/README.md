# ONERFINANS bildirim sunucusu

Bu dizin isteğe bağlı Cloudflare Workers Free + D1 bildirim servisini içerir.
Uygulama GitHub Pages'de kalır, finansal kayıtlar IndexedDB'de kalır.
Sunucu yalnızca cihaz kimliği, tarayıcı push adresi, UTC bildirim zamanları
ve son gönderim/test zamanını saklar. Eşleştirme kodu, özel VAPID anahtarı ve
cihazın push adresi hassas bağlantı bilgileridir; GitHub'a yazılmaz.

## Yayına alma (Cloudflare hesabı ve açık onay gerekli)

1. Cloudflare hesabınızda Workers & Pages'i açın ve Free planı kullanın.
2. Bu dizinde `npx wrangler login` ile kendi hesabınızda oturum açın.
3. `npx wrangler d1 create onerfinans-reminders` ile D1 veritabanını oluşturun.
   Çıktıdaki database_id değerini wrangler.toml içindeki yer tutucuya yazın.
4. `node keys.mjs` komutunu yalnız kendi bilgisayarınızda çalıştırın. Public key
   değerini wrangler.toml'a yazın; diğer iki değeri yalnız Cloudflare secrets
   olarak kaydedin. Sohbete, GitHub'a, ekran görüntüsüne veya loglara koymayın.
5. `npx wrangler d1 execute onerfinans-reminders --remote --file schema.sql`
   komutuyla şemayı oluşturun.
6. `npx wrangler secret put VAPID_PRIVATE_JWK` ve
   `npx wrangler secret put PAIRING_TOKEN` komutlarıyla ilgili değerleri girin.
   Wrangler sürümünüz Worker'ı önceden oluşturmayı gerektirirse önce hazırlık
   dağıtımı yapın; eksik secret olduğunda API kayıt kabul etmez.
7. `npx wrangler deploy` ile Worker'ı dağıtın. Cron Triggers ekranında
   `*/5 * * * *` tetikleyicisini ve D1 binding DB'yi doğrulayın.
8. V6 yayınlandıktan sonra ONERFINANS → Ayarlar → Ödeme Bildirimleri bölümüne
   Worker HTTPS kök adresini ve eşleştirme kodunu girip Bildirimleri Aç'a basın.
   Android Chrome bildirim iznini verin. Test bildirimi ile telefon kilitliyken
   teslimatı sınayın. Kod tarayıcıda yerel saklanır, JSON yedeğine girmez.

APP_ORIGIN, uygulamanın gerçek HTTPS origin'i ile aynı olmalı; varsayılan
https://oneraltintop.github.io. VAPID_SUBJECT iletişim için geçerli HTTPS URL'dir.
Farklı bir cihazı ayrı ayrı etkinleştirebilirsiniz. Bildirimi kapatınca yerel
abonelik kaldırılır ve sunucu cihaz kaydını siler; bağlantı yoksa silme bekler.

## Mevcut v6 kurulumunu güncelleme

Önce mevcut Worker kodunu, ardından PWA'yı güncelleyin. Mevcut D1 bağlantısını,
Worker adresini, cron ayarını, VAPID anahtarlarını ve eşleştirme kodunu koruyun.
Yukarıdaki ilk kurulum adımlarını tekrarlamayın. Şema değişikliği gerekmez.
Uygulamada Yenile ile v7'ye geçin. Eski v6 istemcisi, güncellenene kadar
saati gelmiş bir bildirimi eşitleme sırasında hâlâ listeden çıkarabilir.

## Zamanlama ve sınırlar

10.00 ve 22.00 Türkiye saati (07.00 ve 19.00 UTC), vadenin bir gün öncesinde
ve vade gününde, yalnız ödenmemiş giderler. Aynı saatte vadesi olan ödemeler
tek genel bildirim. Sonraki açılış, veri değişimi, çevrimiçi olma ve görünür
uygulamada 10 dakikalık aralık, 366 günlük geleceği yeniden eşitler.
İstemci, son 15 dakikadaki açık bildirim saatini de listeye ekler. Worker bu
saati yalnızca aynı cihazın önceki planında da varsa korur. Örneğin 10.00.01'de
eşitleme, 10.00.05'te çalışacak cron için 10.00 saatini korur. Son açık gider
ödenirse eşitleme bu saati kaldırır. Cron gönderimi üstlendikten sonra yola
çıkan bir bildirimi geri almak mümkün değildir. Eşitleme last_sent değerini
sıfırlamaz. Ağda geçilen süre için tanınan bir dakikalık doğrulama payı,
15 dakikayı aşmış bir bildirimin gönderilmesine izin vermez.

Uygulama kapalıyken Cloudflare cron işi sunucuda çalışır. Geçici sunucu hataları
15 dakikalık pencere içinde yeniden denenir. Push hizmeti mesajı 1 saate kadar
saklayabilir; telefon internetsiz, bildirim izni kapalı veya işletim sistemi
engelliyorsa dakik teslim garanti edilemez. Çevrimdışı değişen ödemeler
sunucuyla eşitlenene kadar eski plan kalır. Kapatılan aboneliğe push gönderilemez.

Cloudflare Free kotaları geçerlidir. Ücretli planı etkinleştirmeyin.
Bu uygulama kişisel kullanım için ortak, yüksek entropili bir eşleştirme
kodu kullanır. Kodu başka kişilerle paylaşmayın; sızarsa Worker secret'ını
yenileyip cihazları yeniden eşleyin. Worker loglarında hassas adres ve kod yazdırılmaz.
Chrome Android önceliklidir; desteklenen diğer Web Push uç noktaları da kabul edilir.

## Test

Depo kökünde Node 24 ile `npm test`: ödeme tarihleri, sunucu kayıt ve iptal
işlemi, tekrar gönderim, VAPID imzası, tarayıcı bildirim işleyicisi ve yerel
istemci senaryoları. Canlı Cloudflare ve gerçek telefon uçtan uca testi dağıtım
sonrası yapılmalıdır.
