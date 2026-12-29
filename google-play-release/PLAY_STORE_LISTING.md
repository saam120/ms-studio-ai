# دليل وملفات نشر MS Studio AI على متجر Google Play

![MS Studio AI Feature Graphic](/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/d835229c-4a5b-4800-abeb-0f3cfefa9477/ms_play_feature_graphic_1798521911508.jpg)

> [!IMPORTANT]
> متجر Google Play يتطلب رفع ملف **`.aab` (Android App Bundle)** موقّع بمفتاح إصدار رسمي عبر حساب المطور الخاص بك على **Google Play Console** (`https://play.google.com/console`). جميع الملفات الجاهزة للرفع تم بناؤها والتحقق منها رسمياً بواسطة أداة Google `bundletool`.

---

## 1. الملفات الجاهزة للرفع في مجلد الإصدار

| الملف | المواصفات | المسار |
|---|---|---|
| **حزمة التطبيق الموقّعة (.aab)** | `com.msstudio.ai.player` · `v1.2.0` (`versionCode 3`) · `targetSdk 35` · `468 KB` · متحقّق عبر `bundletool` | [MS-Studio-AI-release.aab](file:///home/antigravity/google-play-release/MS-Studio-AI-release.aab) |
| **مفتاح التوقيع الرسمي (Upload Keystore)** | RSA 2048-bit صالح 25 سنة (`alias: msstudio-upload`) — **احتفظ بنسخة احتياطية آمنة منه دائماً!** | [ms-studio-upload-key.jks](file:///home/antigravity/google-play-release/ms-studio-upload-key.jks) |
| **أيقونة المتجر (App Icon)** | `512 × 512 px` · PNG 32-bit (`296 KB`) | [app-icon-512x512.png](file:///home/antigravity/google-play-release/assets/app-icon-512x512.png) |
| **الصورة الترويجية (Feature Graphic)** | `1024 × 500 px` · PNG (`642 KB`) | [feature-graphic-1024x500.png](file:///home/antigravity/google-play-release/assets/feature-graphic-1024x500.png) |
| **سياسة الخصوصية (عربي + إنجليزي)** | صفحة HTML جاهزة للاستضافة على GitHub Pages أو أي رابط عام | [privacy-policy.html](file:///home/antigravity/google-play-release/privacy-policy.html) |
| **ملف APK مطابق للتجربة المباشرة** | موقّع بنفس مفتاح الإصدار للتثبيت والاختبار السريع | [MS-Studio-AI.apk](file:///home/antigravity/android-app/dist/MS-Studio-AI.apk) |

---

## 2. نصوص المتجر الجاهزة للنسخ واللصق

### العربية (`ar`)
- **اسم التطبيق (App Name):** `MS Studio AI`
- **الوصف المختصر (Short Description — 78 حرفاً):**
  `مشغّل موسيقى وفيديو بالذكاء الاصطناعي: معادل 10 نطاقات، عزل كاريوكي، ومحوّل صيغ`
- **الوصف الكامل (Full Description):**
  ```text
  MS Studio AI هو مشغّل الموسيقى والفيديو الاحترافي المدعوم بالذكاء الاصطناعي والعمل الكامل بدون إنترنت!

  أبرز الميزات:
  • صوت عالٍ ونقي بجودة استوديو: معادل صوت احترافي 10 نطاقات، معزز صوت حتى 300% مع محدّد حماية من التشويش، تعزيز الجهير (Bass Boost)، وصدى ثلاثي الأبعاد.
  • استوديو الذكاء الاصطناعي (AI Studio):
    - مساعد DJ ذكي ينشئ قوائم التشغيل حسب مزاجك ويرتب قائمة الانتظار بتدفق BPM تناغمي.
    - تحليل البصمة الصوتية (Audio DNA) والماسترينغ التلقائي لـ 7 بيئات استماع (سماعات رأس، سيارة، حفلة، استوديو، ليلي هادئ).
    - عزل صوت المغني بالوقت الفعلي (وضع الكاريوكي) أو إبراز الغناء والبودكاست.
    - ترجمة ومزامنة وتوليد كلمات الأغاني المتزامنة (.LRC) ثنائية اللغة (عربي ↔ إنجليزي).
  • محوّل صيغ الصوت والفيديو + صانع نغمة الرنين (WAV).
  • وضع الأسطوانة الدوارة بملء الشاشة، 4 مؤثرات مرئية حية، ألوان متكيفة تلقائياً من غلاف الأغنية، ومؤقت نوم بخفت تدريجي.
  • يعمل 100% بدون إنترنت وبخصوصية كاملة على جهازك.
  ```

### English (`en-US`)
- **App Name:** `MS Studio AI`
- **Short Description (77 chars):**
  `Offline AI Music & Video Player: 10-Band EQ, 300% Booster, Karaoke & Converter`
- **Full Description:**
  ```text
  MS Studio AI is an offline-first, AI-powered Hi-Fi Music & Video Player built for pure, loud studio sound.

  Key Features:
  • Loud & Crystal-Clear Audio DSP: 10-band equalizer with 10 presets, safe 300% volume booster with brickwall anti-clipping limiter, Bass Boost, 3D Reverb, smooth Crossfade, Speed control, and A-B Loop.
  • Built-In AI Studio:
    - AI DJ assistant that builds mood playlists and harmonic BPM queues.
    - Real-time Audio DNA analyzer & 7-profile AI Auto-Mastering (Headphones, Car, Club, Studio, Late Night, Vocal).
    - Real-time AI Karaoke vocal remover & Vocal Focus isolation.
    - Synced LRC karaoke lyrics with bilingual translation and auto-sync editor.
  • Audio/Video Format Converter & visual Waveform Ringtone Cutter (WAV).
  • Fullscreen Vinyl Mode, 4 live 60fps Audio Visualizers, Adaptive Album Art Colors, Sleep Timer, and 100% offline privacy.
  ```

---

## 3. إجابات نماذج Google Play Console (جاهزة)
- **الفئة (Category):** `Music & Audio` (الموسيقى والصوت)
- **نوع التطبيق:** مجاني (`Free`) · بدون إعلانات (`Contains ads: No`)
- **أمان البيانات (Data Safety):**
  - *Does your app collect or share any of the required user data types?* → **No (لا)**
- **مبرّر أذونات الوسائط (`READ_MEDIA_AUDIO` / `READ_MEDIA_VIDEO`):**
  - *"MS Studio AI is a local offline music and video player. These permissions are required solely to discover, organize, play, and convert user-owned audio and video files stored locally on the device."*

---

## 4. خطوات الرفع على Google Play Console (5 دقائق)
1. افتح [Google Play Console](https://play.google.com/console) وسجّل الدخول بحساب المطور (رسوم التسجيل لمرة واحدة \$25 إذا لم يكن لديك حساب بعد).
2. اضغط **Create app (إنشاء تطبيق)** ← اكتب `MS Studio AI` ← اختر اللغة الافتراضية `Arabic` ← `App` ← `Free`.
3. من قسم **Main store listing** ارفع [app-icon-512x512.png](file:///home/antigravity/google-play-release/assets/app-icon-512x512.png) و[feature-graphic-1024x500.png](file:///home/antigravity/google-play-release/assets/feature-graphic-1024x500.png) + لقطتي شاشة من جوالك، والصق الوصف أعلاه.
4. من **App content** أضف رابط **سياسة الخصوصية** (يمكنني نشر [privacy-policy.html](file:///home/antigravity/google-play-release/privacy-policy.html) لك فوراً على GitHub Pages مجاناً لتأخذ رابطاً رسمياً جاهزاً!) وأكمل نموذج **Data safety** (لا يجمع بيانات) وتقييم المحتوى.
5. من **Testing → Closed testing** (مطلوب لحسابات المطورين الشخصية الجديدة: 12 مختبِراً لمدة 14 يوماً قبل النشر العام Production) أو **Production → Create new release**:
   - فعّل **Play App Signing** (الافتراضي)
   - ارفع الملف الموقّع: [MS-Studio-AI-release.aab](file:///home/antigravity/google-play-release/MS-Studio-AI-release.aab)
   - اضغط **Save** ثم **Send for review (إرسال للمراجعة)**.
