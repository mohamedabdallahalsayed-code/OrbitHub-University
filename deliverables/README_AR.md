# ملفات العرض والتسليم

## العرض

افتح `OrbitHub_Presentation.pptx` في PowerPoint. العرض فيه 16 شريحة قابلة للتعديل. فعّل Presenter View عشان تظهر ملاحظات الشرح بالمصري ومراجع الكود لكل شريحة.

## تجربة الموقع

من مجلد المشروع، باستخدام Node.js 22.9 أو أحدث:

1. شغّل `npm ci`.
2. شغّل `npm start` وافتح `http://localhost:4173`.
3. جرّب مستودع عام أو افتح Sample report لو GitHub مش متاح.
4. افتح finding ثم Fix preview واشرح Branch Preview قبل أي تنفيذ.

الربط الفعلي والكتابة على GitHub محتاجين إعداد GitHub App وصلاحيات وتجربة على مستودع اختبار مصرح بيه. العرض المحلي والاختبارات ببيانات تجريبية.

## التحضير

راجع `docs/DEMO_READINESS_AR.md` للحكم وخطة العرض البديلة، و`docs/PROJECT_GUIDE_AR.md` لفهم المشروع، و`docs/OOP_CODE_MAP_AR.md` لأمثلة OOP، و`docs/UNIVERSITY_PRESENTATION_AR.md` للتدريب والأسئلة.

لتشغيل التحقق المحلي، استخدم `npm test` و`npm run typecheck` و`npm run build`. اختبارات المتصفح تحتاج تثبيت Playwright browsers حسب إعدادات المشروع.
