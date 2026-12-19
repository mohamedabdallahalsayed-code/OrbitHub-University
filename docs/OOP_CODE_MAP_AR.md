# خريطة OOP في OrbitHub

## الخلاصة اللي تقدر تدافع عنها

الكود عند commit ‏`d21493799eb8f0a94d39fd12e467f9378f793422` معظمه JavaScript modules ودوال بتتعامل مع بيانات. فيه classين معرفين في كود التطبيق، الاتنين للأخطاء. فيه encapsulation عن طريق closures، وdependency injection بتمرير دوال، وفيه objects بتجمع بيانات مترابطة. مفيش شجرة classes خاصة بالمشروع فيها parent وchildren. وجود object في JavaScript لوحده مش دليل على تصميم OOP.

راجع الملفات الأصلية في الروابط. أرقام السطور تخص النسخة دي، واسم الدالة يساعدك لو السطور اتحركت.

## Classes حقيقية

### ApiError

في [backend/core.cjs](../backend/core.cjs#L6) السطور 6–11. الـ class قالب لإنشاء خطأ له رسالة وبيانات HTTP.

```js
class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    Object.assign(this, { status, code });
  }
}
```

- `extends Error` وراثة من class مدمج في JavaScript. `super(message)` يهيئ الجزء الخاص بـ Error.
- الـ state هنا `message` من Error و`status` و`code` على الـ instance. الحقول الأخيرة public. مفيش private fields أو methods إضافية معرفة في ApiError.
- `invalid` و`denied` عند السطر 13–14 بيرجعوا instances عن طريق `new ApiError`. مثلًا `repoRef` عند 15 يرمي نتيجة `invalid` لو المرجع غلط. السيرفر كمان بينشئ ApiError مباشرة، زي التحقق من الجلسة عند `server.cjs:331`.
- طبقة HTTP في `server.cjs:642` بتتعامل مع الخطأ عشان ترجع status ورسالة مناسبة. الـ class بيوحد شكل الخطأ، والدوال بتحدد الحالة المناسبة.

### OrbitError

في [github.js](../github.js#L27) السطور 27–34.

```js
class OrbitError extends Error {
  constructor(code, message, extra) {
    super(message);
    this.name = 'OrbitError';
    this.code = code;
    Object.assign(this, extra || {});
  }
}
```

- الحالة هي `name` و`code` و`message`، وممكن خصائص إضافية من `extra`. مفيش methods مخصصة غير constructor.
- `githubResponseError` عند `github.js:61` ينشئ أخطاء مناسبة لحالات زي 404 وrate limit. `gh` عند 104 يرمي الخطأ، و`scanFromWebsite` عند 1380 يستخدم نوعه في التعامل مع الفشل.
- الـ instance بيتنقل من محرك الفحص للواجهة أو السيرفر. ده class مختلف عن ApiError، والاتنين بيورثوا من Error مباشرة.

### إيه الفرق بين أنواع الـ objects هنا؟

- `new ApiError(...)` و`new OrbitError(...)` بيعملوا instances من classes المشروع.
- `{ owner, repo, path }` اللي بيرجع من `repoRef` عند `backend/core.cjs:15` هو object literal عادي. ملوش class معرف باسم Repo.
- `plan` عند `backend/core.cjs:59` object فيه بيانات وoperations. لما يتبعت في HTTP بيتحول JSON، ولما يتقرأ بيرجع بيانات عادية.
- `new Map()` في `server.cjs:33` instance من class مدمج في JavaScript. الجلسات بتتخزن فيه، لكن Map مش class صممه فريق OrbitHub.
- `new THREE.Scene()` في `scene.js:46` object من مكتبة خارجية. استخدامه مفيد للعرض، لكنه مش دليل على hierarchy صممها المشروع.
- `interface` في [backend/contracts.d.ts](../backend/contracts.d.ts#L1) وصف TypeScript لشكل البيانات. مش بيعمل instance وقت التشغيل.

## الأربع مبادئ

### 1. Encapsulation

معناها تجميع الحالة والسلوك والتحكم في طريقة الوصول للحالة. أوضح مثال هنا هو [createApp](../server.cjs#L17).

السطر 33 بيعمل Maps للجلسات والخطط والـ cache جوه الدالة. الدوال `session` و`tokenFor` و`requireSession` بتوصل للحالة دي عن طريق closure. **Closure** يعني الدالة تفضل شايفة المتغيرات اللي اتعرفت حواليها. الكود خارج `createApp` مش بياخد Maps دي مباشرة. السيرفر بيرجع HTTP server ومعاه `beginDrain`، والـ routes بتستخدم دوال التحقق للوصول للجلسات.

مثال تاني [createScanGate](../backend/github-scan-gate.cjs#L6) بيحتفظ بـ `scopes` ويرجع دالة طلب بتستخدمها لتنظيم الطلبات والـ cooldown. ده encapsulation بالـ closure، ومفيش هنا class أو private field بعلامة `#`. مجرد إن دالتين في نفس الملف مش كفاية لإثبات encapsulation.

### 2. Inheritance

`ApiError extends Error` و`OrbitError extends Error` وراثة حقيقية من class مدمج. `super` بيستدعي constructor الأب. مفيش class أب خاص بالمشروع وclass ابن خاص بالمشروع، ومفيش override لـ method مخصصة من parent صممه الفريق. لو الدكتور طلب مثال على hierarchy من تصميمنا، قول إننا معندناش واحدة حاليًا.

إضافة hierarchy لمجرد العرض هتزود التعقيد. لو ظهر أكتر من نوع عملية لهم سلوك مشترك واختلافات واضحة، ساعتها نقدر نقارن الوراثة بالتركيب وتمرير الدوال.

### 3. Polymorphism

المشروع معندوش مثال قوي على overriding بين classes خاصة بيه. فيه تبديل تنفيذ عن طريق نفس شكل الدالة. في `server.cjs:31` السيرفر يختار `config.fetch || fetch`، وبعدين `gh` عند 181 يستخدم الـ fetcher. الاختبارات تقدر تمرر بديل بيرجع ردود محلية. وفي `server.cjs:243` الفحص يقدر يستخدم `config.scan || engine.scanPublicRepo`.

ده **dependency substitution** بعقد سلوكي مشترك. ممكن تشرحه كتنوع في التنفيذ على مستوى الدوال وواجهات JavaScript الديناميكية. مفيش dispatch مبني على وراثة classes هنا. الـ if اللي بيختار severity مجرد قرار عادي، ومش مثال polymorphism.

### 4. Abstraction

معناها إن المستدعي يتعامل مع واجهة أبسط تخفي تفاصيل مش محتاج يعرفها. [authorize](../backend/core.cjs#L71) بياخد `gh` ومرجع repo وتوكن، ويرجع هوية وبيانات repo بعد فحص صلاحيات installation. `executePlan` يستخدمه من غير ما يكرر تفاصيل استعلام installations.

ده abstraction على مستوى الدوال والوحدات. الـ class بتاعة الخطأ كمان بتدي شكل موحد للأخطاء. أغلب التجريد في المشروع software abstraction، ومش كله object-oriented abstraction.

## علاقات ومبادئ التصميم

**Composition** يعني بناء جزء أكبر من أجزاء بيتعامل معاها. **Association** علاقة بين قيم أو objects. **Aggregation** نوع علاقة أجزاء فيها ممكن تعيش بشكل مستقل، ولازم دليل على العلاقة ودورة حياتها. **Dependency Injection** يعني المستدعي يمرر الخدمة للدالة أو الـ object اللي محتاجها. **Contract** وصف للشكل أو السلوك المتوقع بين جزئين.

مبادئ **SOLID** بتساعدنا نقيم التصميم. هنا هنراجع المسؤولية الواحدة، وإمكانية التوسيع، والاعتماد على abstraction. هنذكر كمان حدود الدليل في كل حالة.

| المفهوم | الدليل والحكم |
| --- | --- |
| Composition | `executePlan` يجمع بيانات `plan` وoperations، ويستخدم `organizer.treeEntries` لبناء شجرة Git. ده تركيب بيانات ووحدات. مثال objects من مكتبة خارجية عند `scene.js:46–53` ينشئ Scene وGroup ويضيف المجموعة للمشهد. مش عندنا class خاصة بتملك classes تانية. |
| Association | `server.cjs:600` يربط الخطة بالجلسة عبر `entry.sessionId` و`s.id`. العلاقة بمعرّفات في Maps، ومفيش علاقة وراثة. |
| Aggregation | الـ report فيه arrays وobjects، لكن الكود مش بيحدد دورة حياة مستقلة لأجزاء من model class. مش مثال قوي على aggregation كعلاقة بين classes. |
| Dependency Injection | `executePlan({ gh, ref, token, plan, audit, ... })` عند `backend/core.cjs:97` يستقبل دوال GitHub والـ audit من السيرفر عند `server.cjs:604`. يقدر الاختبار يمرر بدائل بنفس التوقيع. |
| Interfaces / contracts | `RepoRef` و`BranchExecution` و`SessionResult` في `backend/contracts.d.ts` توصف أشكال البيانات. الأنواع دي وقت التطوير. مش runtime interface أو تحقق تلقائي من JSON. |
| Separation of Concerns | `github.js:586` يحسب التقرير، `app.js:498` يعرضه، و`server.cjs:450` يستقبل طلب الفحص. نفس البيانات بتتنقل بينهم بمسؤوليات مختلفة. |
| Single Responsibility | `analyzeIdentity` عند `backend/identity.cjs:5` يحسب اتجاه وقائمة مراجعة من بيانات الحساب. جلب البيانات في `loadProfile` عند `server.cjs:293`. السيرفر نفسه فيه مسؤوليات كتير، فالمبدأ متطبق جزئيًا. |
| Open/Closed | `createPlan` و`executePlan` بيستقبلوا عمليات منظمة، لكن إضافة نوع جديد هتحتاج تعديل `organizer.validate` و`treeEntries` وغيرهم. مفيش plugin system مفتوح لكل أنواع العمليات. |
| Dependency Inversion | تمرير `gh` و`audit` بيقلل اعتماد منطق التنفيذ على تفاصيل HTTP والملف. ده تطبيق جزئي لفكرة الاعتماد على عقد دالة. مفيش طبقة interfaces منفصلة أو حاوية DI. |

## خريطة كل شاشة للكود

| Website feature | Actual source file | Class / object / module | OOP concept | Exact evidence | Explanation |
| --- | --- | --- | --- | --- | --- |
| Landing والتنقل | `app.js` | `init` و`initMenu` | تنظيم دوال | 1552، 1408 | يربط الأحداث بالواجهة. |
| Hero ثلاثي الأبعاد | `scene.js` | Three.js Scene وGroup | تركيب objects خارجية | 46–53 | ينشئ المشهد ويضيف المجموعة. |
| GitHub login | `server.cjs` | state وsession Maps | Encapsulation | 398–435 | يحفظ حالة الدخول ويتحقق من callback. |
| اختيار repo | `backend/github-integration.cjs` | `discoverRepositories` | abstraction بالدوال | 5–27 | يجمع قائمة مؤهلة من installations. |
| Permission preflight | `backend/core.cjs` | `authorize` | DI | 71–95 | يستقبل `gh` ويفحص الحقوق. |
| X-Ray | `github.js` و`server.cjs` | `scanRepo` و`scan` | DI وmodule | 1067، 243 | مصدر البيانات قابل للتبديل. |
| القواعد والدرجة | `github.js` | `buildChecks` و`buildReport` | دوال على بيانات | 421، 586 | يحول البيانات لمؤشرات. |
| Findings والتقرير | `app.js` | `reportMarkup` و`renderReport` | objects عادية | 287، 498 | يعرض النتائج المحسوبة. |
| Fix preview | `github.js` و`app.js` | `buildFixes` و`openFix` | تركيب بيانات | 1041، 864 | مسودات بخصائص ونص للعرض. |
| تنظيم الملفات | `backend/organizer.cjs` | `discover` و`prepare` و`validate` | abstraction | 16، 79، 113 | يحصر العمليات ويتحقق منها. |
| خطة branch | `backend/core.cjs` | `createPlan` | object literal | 59–69 | يجمع base وعمليات ووقت انتهاء. |
| Commit وPR | `backend/core.cjs` | `executePlan` | DI | 97–139 | ينادي `gh` و`audit` حسب المرحلة. |
| Profile | `server.cjs` | `loadProfile` | module وcache | 293–318 | يجمع عينة repos للحساب. |
| Identity | `backend/identity.cjs` | `analyzeIdentity` | دالة تحويل | 5–31 | ترجع إحصاءات وقائمة مراجعة. |
| README وأدوات التصدير | `github.js` | `readmeFix` و`exportMarkdown` | دوال توليد | 752، 1315 | تبني نصوصًا قابلة للمراجعة. |
| Audit وrollback | `server.cjs` و`backend/core.cjs` | `audit` و`rollback` | closure وDI | 118، 141 | يسجل الأحداث ويجهز مراجعة حذف يدوي. |
| الأخطاء | `github.js` و`backend/core.cjs` | `OrbitError` و`ApiError` | class وinheritance | 27، 6 | أخطاء لها code ورسالة. |
| Rate limits | `backend/github-scan-gate.cjs` | `createScanGate` | closure | 6–50 | يخفي حالة الطابور لكل نطاق. |

## إجابات التقييم

1. **هل OrbitHub object-oriented؟** فيه استخدام محدود وحقيقي للـ classes والـ objects، والتصميم الأساسي modular وprocedural مع دوال تحويل بيانات.
2. **الأقوى** encapsulation بالـ closures، abstraction بواجهات الدوال، وحقن dependencies.
3. **الجزئي** inheritance من Error، وتبديل التنفيذ بعقد دوال، وبعض مبادئ SOLID.
4. **الغائب** hierarchy خاصة بالمشروع، وoverriding بين classes خاصة بيه، وprivate fields. مفيش دليل كافي نسمي كل object مثال OOP.
5. **هل التصميم مناسب؟** فصل التحليل والعرض والتنفيذ مناسب لطبيعة تطبيق Node وbrowser. لو متطلبات المادة بتشترط parent/child من تصميم الطالب، اسأل عن معيار التقييم. اقتراح منفصل ممكن يكون واجهة مصدر بيانات لها تنفيذ GitHub وتنفيذ fixture لو احتجنا سلوك مشترك واضح. ده اقتراح غير منفذ، والحقن الحالي بيغطي احتياج الاختبار.

صيغة تقدر تقولها للدكتور «عندنا classين للأخطاء بيرثوا من Error، وحالة السيرفر متحكم فيها عن طريق closures. منطق الفحص والـ branch متقسم لوحدات ودوال، وفي التنفيذ بنمرر gh وaudit عشان نقدر نختبرهم ببدائل. مفيش عندنا hierarchy خاصة بالمشروع، واختارنا التقسيم ده لأن البيانات والعمليات واضحة.»
