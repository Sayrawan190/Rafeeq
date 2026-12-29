# رفيق الحفظ

تطبيق لحفظ القرآن وتثبيته ومراجعته: مصحف كامل، جدول أسبوعي، تنبيهات مراجعة، سجل إنجازات، دفتر متشابهات، وتنافس بين الأصحاب باسم المستخدم.

- **الواجهة:** React و Vite في `web/`
- **الخادم:** Fastify في `server/`، ويقدّم الواجهة والـ API من نفس المنفذ
- **قاعدة البيانات:** Neon (Postgres). الجداول تُنشأ تلقائياً عند أول تشغيل من `server/schema.sql`

## التشغيل على جهازك

انسخ `.env.example` إلى `.env` وضع فيه `DATABASE_URL` ومفتاحي Google، ثم:

```
npm install
npm run dev
```

وافتح http://localhost:5173

## الرفع على السيرفر

بـ Docker (الأسهل):

```
docker build -t rafeeq .
docker run -d --name rafeeq --restart unless-stopped --env-file .env -p 127.0.0.1:3000:3000 rafeeq
```

أو بـ Node (الإصدار 20.12 أو أحدث، ويُفضّل 24):

```
npm ci
npm run build
NODE_ENV=production npm start
```

ضع أمامه Nginx مع شهادة HTTPS، لأن تسجيل الدخول لا يعمل في وضع الإنتاج على http. ثم اجعل `TRUST_PROXY=true` في `.env`:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

## الدخول بحساب Google

أنشئ OAuth Client من نوع Web application في Google Cloud، وأضف روابط العودة:

- `http://localhost:5173/api/auth/google/callback`
- `https://<الدومين>/api/auth/google/callback`

ثم ضع `GOOGLE_CLIENT_ID` و`GOOGLE_CLIENT_SECRET` في `.env`، وعلى السيرفر ضع أيضاً `APP_URL=https://<الدومين>`. هذه طريقة الدخول الوحيدة، ولا يعمل الخادم بدون المفتاحين. وقبل الإطلاق اضغط Publish app في صفحة Audience.

للتأكد أن الخادم وقاعدة البيانات يعملان: `/api/health`

## التثبيت والإشعارات

التطبيق يُضاف إلى الشاشة الرئيسية من الملف الشخصي. الإشعارات تعمل على أندرويد من المتصفح أو التطبيق المثبّت، وعلى الآيفون (iOS 16.4 فأحدث) من التطبيق المضاف إلى الشاشة الرئيسية فقط. تحتاج HTTPS، ما عدا `localhost`.

لا تحتاج مفاتيح: ينشئها الخادم مرة واحدة ويحفظها في جدول `settings`. إذا حُذف هذا الجدول يلزم كل مستخدم أن يفعّل الإشعارات من جديد. ضع `APP_URL` على السيرفر، فخدمات الإشعارات تطلبه.

التذكيرات تُرسل من الخادم أول كل ساعة، فيجب أن يبقى شغالاً.

## نص القرآن

النص من [مشروع تنزيل](https://tanzil.net) (الرسم العثماني) دون تعديل، وتقسيم الصفحات والأسطر على مصحف المدينة من واجهة Quran.com.
صفحات القراءة تُرسم بخطوط مجمع الملك فهد: خط لكل صفحة في `web/public/quran/fonts` (نحو 47 ميجابايت كلها، ويحمّل المتصفح خط الصفحة المفتوحة والمجاورة لها فقط). كل صفحة 15 سطراً بنفس المقاس.
الأمر `npm run quran:build` يعيد بناء ملفات `web/public/quran`، ويقارن المصدرين كلمة بكلمة ويتوقف عند أي اختلاف. لا تعدّل هذه الملفات يدوياً.

## حسابات تجريبية

`npm run mock` يضيف ثلاثة منافسين وهميين لتجربة «تنافس»، و`npm run mock:clear` يحذفهم. احذفهم قبل الإطلاق.

## الاختبارات

`npm test` يعمل على قاعدة بيانات مؤقتة في الذاكرة، ولا يلمس Neon.
