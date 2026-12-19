# دليل فهم OrbitHub

## منين تبدأ

راجعت الكود على branch ‏`feature/orbithub-engineering-ux` عند commit ‏`d21493799eb8f0a94d39fd12e467f9378f793422`. المراجع هنا أرقام سطور في النسخة دي. لو الكود اتغير، ارجع لاسم الدالة كمان.

## OrbitHub بيعمل إيه؟

تخيل إنك بتراجع GitHub repository قبل ما تشتغل عليه أو تعرضه في مقابلة. محتاج تعرف هل فيه README واضح، النشاط عامل إزاي، وهل فيه مشاكل ظاهرة تستاهل مراجعة. OrbitHub بيجمع معلومات عامة من GitHub، ويطلع تقرير فيه درجة وملاحظات واقتراحات. تقدر تراجع مسودة ملف، ولو عندك الصلاحيات وتأكدت من الخطة، تطلب branch وPull Request منفصلين.

اللي يستفيد منه طالب بيجهز portfolio، أو صاحب مشروع بيراجع توثيقه، أو reviewer عايز نقطة بداية. في GitHub نفسه تقدر تتصفح الملفات والـ commits، لكن هنا المعلومات بتتجمع في شاشة واحدة ومعاها قواعد واضحة واقتراحات قابلة للمراجعة. الدرجة تقديرية، ومش شهادة إن الكود آمن أو خالي من الأخطاء.

**Repository** مشروع Git بيتتبع الملفات وتاريخها. **Commit** لقطة مسجلة من التغييرات. **Branch** اسم لمسار شغل يشير لـ commit. **Pull Request** طلب مراجعة تغييرات قبل دمجها. المصطلحات دي مهمة لما نشرح خطوات التنفيذ.

**Fork** نسخة من repo تحت حساب تاني. **SHA** معرّف للمحتوى أو النسخة في Git. **GitHub App installation** تثبيت التطبيق على حساب أو organization مع اختيار المستودعات والصلاحيات. **Rate limit** حد لعدد الطلبات خلال مدة معينة.

### كلام بسيط في 30–45 ثانية

«OrbitHub موقع بيساعدنا نفهم حالة أي public GitHub repository بسرعة. بندخل اسم المشروع، وهو بيقرأ بيانات زي README والملفات والـ commits، ويحسب مؤشرات للتوثيق والنشاط والمخاطر والمشاركة. بعد كده بيعرض findings مرتبة ومعاها اقتراحات. لو صاحب المشروع ربط GitHub وعنده الصلاحيات، يقدر يراجع تغييرات على branch منفصل ويفتح Pull Request. الفكرة إن المراجعة تبقى أوضح، والـ main branch يفضل زي ما هو لحد ما حد يراجع ويقرر.»

## الصورة الكبيرة

- **Browser** هو البرنامج اللي فاتح فيه الموقع. **Frontend** هو الواجهة اللي بتشتغل جواه، زي HTML في `index.html` وCSS في `styles.css` وسلوك الأزرار في `app.js`.
- **Server** برنامج شغال على جهاز وبيستقبل requests. هنا Node.js بيشغّل `server.cjs`، وبيقدم الملفات والـ API. **Backend** هو منطق السيرفر، زي التحقق من الصلاحيات وحفظ الـ audit.
- **Client** أي طرف بيطلب خدمة. الـ browser عميل للسيرفر، والسيرفر نفسه عميل لـ GitHub. **API** اتفاق على عنوان الطلب وشكله والرد، زي `POST /api/scan`. **JSON** شكل نصي للبيانات فيه مفاتيح وقيم.
- بيانات GitHub جاية من GitHub API. حالة الشاشة زي الاختيارات الحالية ونتيجة التقرير بتتخزن مؤقتًا في الـ browser. على السيرفر فيه sessions وplans وcache في الذاكرة، وملف audit على القرص. الـ cache نسخة مؤقتة لتقليل تكرار الطلبات.
- **Authentication** معناه نتأكد أنت مين. **Authorization** معناه نتأكد أنت مسموح لك تعمل إيه على repository معين. تسجيل الدخول لوحده مش تصريح بإنشاء branch.

### لما تفتح الموقع

1. السيرفر بيقدم الملفات المسموح بيها من `server.cjs` قرب سطر 630، وبيضيف علامة `orbithub-api` للصفحة. الواجهة بتستخدم العلامة عشان تعرف إن API متاح.
2. `app.js:1552` يبدأ `init`، ويجهز demo report ويشغل handlers بتاعة الأزرار والتنقل والربط. الـ demo بيانات محلية للعرض.
3. `initIntegration` عند `app.js:1077` بيطلب `/api/session` عشان يعرف حالة الدخول. لو OAuth مش متظبط، الربط مش متاح، لكن القراءة العامة تفضل ممكنة.
4. `scene.js:16` بيحمّل Three.js محليًا لرسمة الـ hero. لو التحميل أو WebGL فشل، `fallback` بيظهر بديل. الرسمة دي للعرض ومش تحليل فعلي للـ repo.

## خريطة الأجزاء

| الجزء | مسؤوليته | بيتعامل مع مين |
| --- | --- | --- |
| `index.html` و`styles.css` | عناصر الشاشة والشكل والاستجابة لأحجام العرض | `app.js` و`scene.js` |
| `app.js` | أحداث المستخدم، عرض التقارير، حالة الواجهة والـ dialogs | `OrbitHub` من `github.js` وAPI السيرفر |
| `github.js` | قراءة GitHub، تطبيع البيانات، حساب المؤشرات، المسودات وتصدير Markdown | الـ browser أو Node حسب الاستدعاء |
| `server.cjs` | HTTP routes، الجلسات، الحماية، التخزين المؤقت والـ audit | وحدات `backend/` وGitHub |
| `backend/core.cjs` | التحقق من المرجع والخطة والصلاحيات والتنفيذ ومراجعة rollback | دوال `gh` و`audit` اللي السيرفر بيمررها |
| `backend/organizer.cjs` | اقتراح نقل/حذف ملفات مؤهلة، مراجعة الروابط والتحقق من العمليات | شجرة الملفات وقراءة blobs من السيرفر |
| `backend/identity.cjs` | تحويل بيانات الحساب والـ repos لملخص واتجاه مقترح | `/api/profile` |
| `backend/github-integration.cjs` | اكتشاف repos متاحة للتطبيق والمستخدم | GitHub installations |
| `backend/github-scan-gate.cjs` | تنظيم طلبات GitHub وفترات الانتظار بعد rate limit | دالة fetch والـ server |
| `backend/live-test.cjs` | قيود بيئة اختبار محددة لو اتفعّلت | مراجع الـ repos في السيرفر |
| `backend/contracts.d.ts` | أنواع TypeScript لوصف شكل البيانات وفحصها وقت التطوير | مش كود تشغيل أو classes |

## دليل المميزات

### 1. Landing والتنقل

المستخدم بيشوف مقدمة وزر scan وروابط للأقسام. `initHeader` و`initMenu` في `app.js:1375` و`1408` بيتعاملوا مع التمرير والقائمة على الموبايل. `init` بيربطهم بالـ DOM، يعني تمثيل عناصر HTML جوه المتصفح. المدخل هنا ضغطات وحالة الشاشة، والخرج تغيير عناصر وخصائصها. ده تنظيم بالدوال وحالة الواجهة.

### 2. GitHub connection وAuthentication

زر الدخول بيفتح `/auth/github`. السيرفر يولّد state وPKCE verifier، ويحفظهم مؤقتًا عند `server.cjs:398`. **PKCE** ربط طلب الدخول بكود سري مؤقت عشان تبادل الكود يبقى مرتبط بالطلب الأصلي. الـ callback عند `408` بيتحقق من state، ويبادل code مع GitHub، ويقرأ `/user` قبل إنشاء session. الـ browser بياخد cookie للجلسة، والتوكن بيفضل على السيرفر. `tokenFor` عند `81` بيحاول يعمل refresh عند قرب انتهاء الصلاحية لو فيه refresh token. الجلسة المحلية ليها مدة ساعة.

### 3. Repository discovery وPermission preflight

بعد الدخول، زر البحث بيطلب `GET /api/github/repositories` من `app.js:1120`. `discoverRepositories` عند `backend/github-integration.cjs:5` بيقرأ installations والـ repos المتاحة، ويختار العامة اللي فيها push permission وإعدادات التطبيق المطلوبة. القائمة محدودة وقد تكون ناقصة. الاختيار بيملأ حقل الفحص ويبدأ scan. زر Verify بيطلب `POST /api/github/verify`، والسيرفر يستدعي `authorize` عند `backend/core.cjs:71` عشان يتحقق من المستخدم والـ repo وصلاحيات installation واختيار المستودع. التحقق ده قراءة فقط، والتنفيذ يعيد التحقق.

### 4. X-Ray scanning

`initScan` عند `app.js:627` ينظف الإدخال عن طريق `parseRepoInput` في `github.js:147`، وبعدها ينادي `OrbitHub.scanRepo`. الاسم المصدّر ده بيشير لـ `scanFromWebsite` عند `github.js:1380`. مع السيرفر بيبعت owner وrepo إلى `/api/scan`، والسيرفر بينادي `scan` عند `server.cjs:243`. الدالة تستخدم cache حسب هوية التوكن والـ repo، وتجمع الطلبات المتطابقة الجارية. لو مفيش علامة API، `scanFromWebsite` يقدر ينادي محرك الفحص مباشرة من المتصفح.

`scanRepo` عند `github.js:1067` بيقرأ metadata واللغات وملفات الجذر وcommits آخر 12 أسبوع بحد أقصى 300، وREADME وأحدث release ومعلومات المالك. بعض القراءات ليها fallback عن طريق `safe`. لازم الـ repo تكون public. معلومات ناقصة ممكن تأثر على التقرير، و`coverage` بتوضح بعض حدود التغطية.

### 5. Analysis وFindings

`buildReport` عند `github.js:586` بيحوّل البيانات لـ report. `buildActivity` عند `312` بيحسب نشاط الأسابيع، و`buildChecks` عند `421` بيحدد قواعد التوثيق والنشاط والمخاطر والمشاركة. `scanTextForSecrets` عند `400` بيبحث عن أنماط شبيهة ببيانات حساسة في نطاق محدود، وممكن يفوّت حالات أو يطلع إنذار كاذب. الدرجة الكلية بتوزن المجموعات 30% و30% و25% و15% بالترتيب. عند `622` بتتجمع الـ findings من القواعد اللي ما حققتش وزنها، وتتمنع التكرارات حسب المفتاح، وتتفرز حسب severity. فيه درجات high وmed وlow وinfo في ترتيب `github.js:25`.

### 6. Report وMetrics

`renderReport` عند `app.js:498` بيعرض النتيجة، و`reportMarkup` عند `287` بيجهز أجزاء التقرير. المدخل object فيه `score` و`metrics` و`findings` و`fixes`. الواجهة بتعرض الدرجات والملاحظات والتبويبات. `exportMarkdown` عند `github.js:1315` بيحول التقرير لنص Markdown للتصدير المحلي.

### 7. Fix previews وREADME tools

`buildFixes` عند `github.js:1041` بيجهز مسودات حسب النواقص زي README وLICENSE و.gitignore. `openFix` و`renderFix` في `app.js:864` و`882` بيعرضوا المسودة، و`initFix` بيربط النسخ والتنزيل. المسودة بتفضل محلية لحد ما المستخدم يختار مسار الـ branch. راجع النص والأوامر والترخيص قبل الاستخدام. فيه كمان تصدير تقرير وprofile Markdown، وكل واحد له وظيفة مختلفة.

### 8. Branch planning وFile changes

`refreshBranch` عند `app.js:1048` يعرض الملفات المقترحة، و`inspectRepository` داخل `initIntegration` يطلب خيارات التنظيم. `backend/organizer.cjs:16` يكتشف ملفات مؤهلة للنقل أو حذف ملفات مؤقتة. `prepare` عند `79` يراجع الروابط المدعومة ويجهز تحديثات، و`validate` عند `113` يتحقق من المسارات والـ SHA والعمليات. مش كل ملف ينفع يتحرك، ومش كل رابط بيتعدل تلقائيًا.

الاختيارات تروح لـ `/api/branch/preview` عند `server.cjs:523`. السيرفر يقرأ snapshot ويجهز خطة فيها base SHA وbranch عشوائي وoperations وبيانات PR. `createPlan` عند `backend/core.cjs:59` بيولد الخطة، والسيرفر يحتفظ بيها مرتبطة بالجلسة لو المستخدم مسجل. صلاحيتها 10 دقايق. الواجهة تعرضها عند `app.js:1243` وتطلب تأكيد واضح.

### 9. Commit وPull Request

`/api/branch/execute` عند `server.cjs:596` يتحقق من الجلسة وCSRF والتأكيد وملكية الخطة. **CSRF** محاولة تخلي المتصفح يبعت طلب باسم المستخدم من موقع تاني، والـ server بيقارن origin وCSRF token. `executePlan` عند `backend/core.cjs:97` يعيد التحقق من الصلاحيات والـ base والملفات، ويسجل intent قبل طلب كتابة Git tree ثم commit ثم ref للـ branch ثم PR. الـ tree وصف الملفات، والـ commit لقطة مرتبطة بأب، والـ ref اسم بيشير للـ commit. الـ PR طلب مراجعة ودمج من GitHub. التطبيق مش بيدمج تلقائيًا. بعض الفشل بعد الإرسال يخلي النتيجة غير مؤكدة، فراجع GitHub قبل إعادة المحاولة.

### 10. Profile وIdentity

نموذج الاسم في `app.js:1325` يطلب `/api/profile`. `loadProfile` عند `server.cjs:293` يقرأ بيانات الحساب وعينة تصل لـ 500 repo عامة. السيرفر قد يقرأ pinned repos لو فيه جلسة مناسبة. `analyzeIdentity` عند `backend/identity.cjs:5` يعد اللغة الأساسية لكل repo غير fork، ويطلع نسب وقائمة مراجعة واتجاه مقترح لو فيه متصدر واحد. `renderIdentity` عند `app.js:948` يعرض النتيجة باستخدام `OrbitHub.buildIdentity` من `github.js:1242`، و`initIdentity` عند `992` يساعد في إنشاء snapshot قابل للتنزيل. ده وصف للعينة، مش قياس لمهارات الشخص.

### 11. Audit وError recovery

`audit` عند `server.cjs:118` يكتب JSONL، يعني كل سطر JSON مستقل، مع ترتيب الكتابات وsync وحد حجم. `readRecords` عند `143` يتحقق من السجل، و`/api/branch/audit` يعرض سجلات المستخدم عند `611`. `rollback` عند `backend/core.cjs:141` يراجع صاحب العملية وSHA والـ PRs المفتوحة ويقترح أمر حذف يدوي مشروط بالـ SHA. لازم تراجع GitHub تاني قبل تشغيل أي أمر. السجل مش ضمان إن كل طلب بعيد نجح.

`gh` في `server.cjs:181` يحول أخطاء GitHub لرد مفهوم. `createScanGate` عند `backend/github-scan-gate.cjs:6` ينظم الطلبات ويحفظ cooldown عند بعض حدود الاستخدام. الواجهة تعرض الخطأ وتسمح بالمحاولة حسب الحالة. `/health/ready` عند `server.cjs:362` يفحص استعداد التخزين المحلي وحالة الإغلاق، ومش بيتأكد من GitHub.

## المدخلات والمخرجات بين الأجزاء

الجدول ده يساعدك تربط كل حاجة شايفها على الشاشة بالبيانات اللي بتتحرك. المسارات أسماء API داخلية، والدوال المذكورة موجودة في الملفات اللي فوق.

| الميزة | المدخل | المعالجة والخرج | الفايدة |
| --- | --- | --- | --- |
| Landing والتنقل | ضغطات وتمرير | `initMenu` و`initHeader` يحدثوا عناصر الصفحة | الوصول للأقسام |
| الدخول | موافقة المستخدم وcode وstate | callback يتحقق ويعمل session؛ `/api/session` يرجع حالة الدخول | معرفة المستخدم |
| اكتشاف المستودعات | session token على السيرفر | `discoverRepositories` يرجع قائمة public repos مؤهلة ضمن حدود البحث | اختيار repo |
| التحقق | owner وrepo وCSRF | `authorize` يراجع الهوية والصلاحيات ويرجع نتيجة preflight | توضيح الوصول قبل التنفيذ |
| X-Ray | owner وrepo | `scanRepo` يجمع بيانات GitHub ويرجع report | نظرة سريعة |
| قواعد التحليل | metadata وREADME وملفات وcommits | `buildChecks` و`buildReport` ينتجوا درجات وfindings | ترتيب الأولويات |
| عرض التقرير | report object | `renderReport` و`reportMarkup` يحدثوا DOM | قراءة النتائج |
| المسودات | تقرير ومفتاح fix | `buildFixes` و`openFix` يعرضوا نص الملف | مراجعة محلية |
| README | معلومات التقرير أو README الأصلية في مسار preview | `readmeFix` و`makeReadmeAdditions` يجهزوا نصًا للمراجعة | تحسين التوثيق |
| تنظيم الملفات | شجرة Git واختيارات المستخدم | `discover` و`prepare` يرجعوا عمليات وتحديثات روابط مؤهلة | مراجعة النقل والحذف |
| خطة branch | الملفات المختارة وbase SHA | `createPlan` يرجع خطة مؤقتة يعرضها المتصفح | فهم التغييرات قبل الموافقة |
| تنفيذ وPR | planId وتأكيد وجلسة | `executePlan` يتحقق ويطلب Git objects وbranch وPR، ويرجع النتيجة | مراجعة التغيير على GitHub |
| Profile | username | `loadProfile` يجمع عينة ويرجع بيانات عامة | ملخص الحساب |
| Identity | بيانات الحساب وrepos | `analyzeIdentity` يرجع نسب وقائمة، و`buildIdentity` يجهز العرض | وصف اتجاه العينة |
| التصدير | report أو snapshot | `exportMarkdown` أو `downloadFile` ينتجوا ملفًا محليًا | مشاركة نتيجة المراجعة |
| Audit | أحداث التنفيذ وهوية المستخدم | `audit` يحفظ، و`readRecords` يقرأ السجلات | تتبع النتائج |
| الأخطاء والاسترداد | خطأ HTTP أو انقطاع | `githubResponseError` يفسر الرد، و`rollback` يجهز مراجعة حذف يدوي عند السماح | تجنب تكرار عملية غير مؤكدة |

## افتح الكود واقرأه معايا

### الواجهة — `app.js:498–505`

```js
state.report = report;
refreshBranch(report);
```

دول أول سطرين جوه `renderReport`. الدالة تحفظ التقرير الحالي وتحدّث خيارات الـ branch قبل بناء HTML. بتستخدم `reportMarkup` وبعدين `bindReport` عشان تربط عناصر النتيجة بالأحداث. المدخل report object، والأثر تحديث الشاشة.

### محرك الفحص — `github.js:1067–1079`

```js
const repoPath = '/repos/' + encodeURIComponent(owner) + '/' + encodeURIComponent(repo);
```

`scanRepo` يبني مسار GitHub من owner وrepo، وبعدها يطلب البيانات عن طريق `gh`. الدالة تجهز المدخل لـ `buildReport` وترجع تقرير. نفس الملف فيه مسار مباشر للمتصفح لو مفيش API محلي.

### حساب الدرجة — `github.js:618–620`

```js
const score = Math.round(
  metrics[0].score * 0.30 + metrics[1].score * 0.30 + metrics[2].score * 0.25 + metrics[3].score * 0.15
);
```

`buildReport` بيجمع درجات المجموعات بأوزان مختلفة ويقرب الناتج. قبلها `buildChecks` بيرجع القواعد، وبعدها التقرير يحتفظ بالنتيجة والـ findings. دي دالة بتحول بيانات، ومفيش class Report هنا.

### الحالة — `server.cjs:33–35`

```js
const sessions = new Map(), oauthStates = new Map(), plans = new Map(), cache = new Map(), pending = new Map(), limits = new Map();
```

السطر جوه `createApp`. الـ Map تخزن قيم بمفاتيح، والدوال الداخلية زي `session` بتقرأ منها. دي طريقة encapsulation بالـ closure. لو عايز تفهم دورة الجلسة، اقرأ `tokenFor` وبعده `requireSession`.

### التحقق قبل الكتابة — `backend/core.cjs:100–106`

```js
const { actor, repo } = await authorize(gh, ref, token);
```

السطر داخل `executePlan`. الدالة بتستقبل `gh` من المستدعي وتستخدمها للتحقق. بعدها تقارن الـ base SHA وتتحقق من شجرة الملفات. `audit` كمان بتيجي كدالة من السيرفر. ده بيسمح للاختبار يبدل الاتصال والتخزين ببدائل.

### حساب الهوية — `backend/identity.cjs:5–13`

```js
for (const repo of repos) if (!repo.fork && repo.language) counts[repo.language] = (counts[repo.language] || 0) + 1;
```

`analyzeIdentity` يعد كل repo غير fork مرة حسب لغتها الأساسية. الدالة ترجع counts بعد تحويلها لقائمة نسب، ومعاها checklist واتجاه مقترح. السيرفر يستدعيها عند `server.cjs:508`. العد ده للمشاريع، مش لعدد سطور اللغات.

ملحوظة مهمة لما تقرأ `github.js:1142–1176`، هتلاقي نص README تجريبي فيه شجرة `src/`. ده نص داخل بيانات demo. مجلد `src/` الفعلي في النسخة دي فيه `.gitkeep`، والكود الأساسي في ملفات الجذر و`backend/`.

## تتبع عملي من الشاشة للكود

### A. الفحص

1. اكتب owner/repo واضغط Run X-Ray. `initScan` يتحقق من الإدخال ويعرض loading.
2. `OrbitHub.scanRepo` في المتصفح ينادي `scanFromWebsite`، اللي يرسل JSON للسيرفر. `scan` يراجع الـ cache أو يشغل `scanPublicRepo`، وهو الاسم المصدّر لـ `scanRepo` الداخلي في `github.js:1432`.
3. المحرك يطلب بيانات GitHub من خلال `gh`، ثم `buildReport` يبني metrics وfindings وfixes. السيرفر يرجع `{ report, cached }`، والواجهة تنادي `renderReport` وتحدث الشاشة.
4. لو الطلب اتلغى، الـ AbortController يوقف الانتظار حسب المسار. لو quota خلصت، راجع رسالة الخطأ قبل تكرار الطلب.

### B. من finding إلى PR

1. افتح المسودة من التقرير. اختيار المسودة لوحده مش بيغير GitHub.
2. اختار الملفات أو عمليات التنظيم. `inspect` و`preview` في السيرفر يقرؤوا الشجرة ويجهزوا خطة. راجع base وbranch وعمليات الملفات ونص الـ PR.
3. بعد تسجيل الدخول، الخطة لازم تكون مرتبطة بالجلسة الحالية. زر التأكيد يرسل planId والتأكيد، مش نص الملف من جديد.
4. `executePlan` يعيد فحص الصلاحيات والنسخة الحالية. بعدها يحفظ intent ويستهلك الخطة، ثم يطلب tree وcommit وref وPR. النتائج المؤكدة أو غير المؤكدة تتسجل حسب المرحلة.
5. الواجهة تعرض رابط PR لو رجع رابط صالح، أو تحذير. لو حصل timeout أو رد غير واضح، راجع GitHub والـ audit قبل أي إعادة. اختبارات المسار ده استخدمت fixtures محلية، والكتابة الحقيقية على GitHub لم تُتحقق.

### C. تسجيل الدخول

1. `/auth/github` ينشئ state وverifier ويحول المتصفح إلى GitHub.
2. `/auth/callback` يتحقق من cookie وstate، ويبادل الكود ويطلب هوية المستخدم. لو نجح، ينشئ session جديدة.
3. `/api/session` يرجع login وCSRF للواجهة. `tokenFor` يتعامل مع refresh لما يلزم. بعدها discovery و`authorize` يتحققوا من الصلاحيات على الـ repo.
4. اختبارات OAuth والـ installation كانت ببدائل محلية. في المهمة السابقة اتعمل فحص public repo حقيقي، وده ما يثبتش نجاح OAuth أو الكتابة الحقيقية. إعداد الدليل الحالي اعتمد على قراءة المصدر، من غير تنفيذ عمليات على GitHub.

## حدود مهمة

المشروع بيعتمد على Node.js واحد، والجلسات والخطط والـ cache بتضيع عند restart. سجل audit محتاج تخزين خاص ومستمر. الفحص مش بيقرأ كل ملفات المشروع، واكتشاف الأنماط مش security audit شامل. لو GitHub وقع أو فيه rate limit، بعض البيانات الاختيارية ممكن تكون ناقصة. تفاصيل الـ OOP في [خريطة الكود](OOP_CODE_MAP_AR.md)، والتدريب على العرض في [دليل التقديم](UNIVERSITY_PRESENTATION_AR.md).
