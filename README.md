# Damka

Ücretsiz ve reklamsız bir Türk daması uygulaması. Bilgisayarda ya da telefonda, internetsiz bile çalışır.

**Oyna:** https://sh4d0whunt3r-xd.github.io/damka/

## Neler var

- **15 bot:** Acemiden ustaya, her biri bir öncekiyle yüzlerce maç oynatılarak ölçülmüş Elo'larla. Zayıf botlar insan gibi hata yapar: uzak kombinasyonları kaçırır, taş verip toplu alma tuzağına düşer.
- **Elo:** Bot maçlarından sonra puanın güncellenir.
- **Antrenman:** İncelediğin maçlardaki hataların türü (tuzağa düşmek, fırsatı kaçırmak, dama yolu açmak, oyun sonu), günlük plan, hedef yolu ve 6 ders.
- **Bulmacalar:** Motorla üretilip denetlenmiş 741 kombinasyon; puan, günün bulmacası ve "Hatalarım" tekrarı (1-3-7-14-30 gün).
- **Oyun incelemesi:** Her hamleye etiket, isabet yüzdesi, değerlendirme grafiği, en iyi devam.
- **Koç modu:** Gerçekten taş kaybettirecek hamleden önce uyarır.
- **Günlük turnuva:** 8 kişilik eleme, her gün yeni tablo.
- **Görünüm:** Kahvehane, Modern ve Sade tema; 2D ya da 3D masa.

## Kurallar

Türk daması: taş ileri ve yana gider, geri gitmez; yeme zorunlu, en çok taş alan yol oynanır; dama uçar; yenen taş hemen kalkar; son sıraya varan taş dama olur ve hamle orada biter. Beraberlik: iki tarafta tek taş, aynı konum üç kez ya da taş alınmadan 32 dama hamlesi.

## Motor

Damka Motor Rust ile yazıldı, tarayıcıda WebAssembly olarak çalışır (`motor/`): bitboard hamle üretimi, PVS arama, LMR, geçiş tablosu. Hamle üreticisi kural motoruyla perft testlerinde birebir aynıdır. Eski JavaScript motoruna karşı eşit sürede yaklaşık +285 Elo.

## Çalıştırma

**Bilgisayarda:** `baslat.bat` (Node.js gerekir), sonra http://localhost:5180

**İnternetten / telefonda:** GitHub Pages adresini aç. Telefonda tarayıcı menüsünden "Ana ekrana ekle" ile uygulama gibi kurulur ve internetsiz de açılır.

`main` dalına gönderilen her değişiklik GitHub Pages'e otomatik yayınlanır. Ayrıntılar: `OKU-BENI.txt`.
