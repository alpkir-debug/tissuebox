# TissueBOX — En Kolay APK Alma Rehberi (3 Adım)

Bilgisayarına **Android Studio veya hiçbir program kurmadan** GitHub üzerinde ücretsiz olarak `.apk` dosyasını oluşturabilirsin:

1. **ZIP dosyasını aç** ve içindeki **tüm dosya/klasörleri** (gizli `.github` klasörü dahil) yeni bir GitHub deposuna (repository) yükle.
   - GitHub'da **New Repository** → **Private** veya **Public** → **Create repository**.
   - Dosyaları sürükleyip bırak veya terminal/GitHub Desktop ile yükle.
2. Yükleme bitince GitHub deposunun üst menüsündeki **Actions** sekmesine tıkla.
   - `Build TissueBOX APK` işlemi otomatik başlayacak (~3–4 dakika sürer).
3. İşlem yeşil tik (✅) olunca içine gir, en alttaki **Artifacts** bölümünden **`TissueBOX-Android-APK`** dosyasına tıkla ve indir.
   - İndirdiğin ZIP'i açtığında içinden **`app-debug.apk`** çıkacak; doğrudan Android telefonuna gönderip kurabilirsin.

## Mobilde Eklenen Özellikler
- **Normal / Gizli Kütüphane geçişi:** Ekranın en üstündeki çubuktan tek dokunuşla Mavi (Normal) ve Turuncu (Gizli) kütüphane arasında geçiş yapabilirsin.
- **Mevcut Supabase senkronizasyonu:** Hesabınla giriş yaptığında kayıtlı videoların ve sosyal özelliklerin aynı şekilde çalışır.
- **Tam ekran mobil uyum:** 680px Chrome eklenti arayüzü telefon ekranına göre otomatik ölçeklenir.
