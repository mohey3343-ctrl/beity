/* اختبارات "بيتي" — بتشغّل التطبيق في متصفح حقيقي (Chromium) وبتتأكد من الحسابات.
   التشغيل:  npm install   ثم   npm test
   كل اختبار في متصفح نضيف (بيانات فاضية)، والتاريخ متثبت على 9 أكتوبر 2026
   عشان النتايج تبقى ثابتة. */
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.gs': 'text/plain; charset=utf-8' };
const NOW = new Date('2026-10-09T10:00:00');

/* جوجل شيت مزيّف على /exec — نفس قواعد Code.gs بالظبط (stale + shrink بالحجم وبعدد الحركات)،
   ومعاه تأخير اختياري عشان نجرب "الصفحة لسه بتحمّل" */
const FAKE = { value: null, updatedAt: 0, delay: 0, postDelay: 0, posts: 0 };
const txCount = j => { try { return (JSON.parse(j).tx || []).length; } catch (e) { return 0; } };
function fakeSheet(req, res) {
  const H = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' };
  const send = o => { res.writeHead(200, H); res.end(JSON.stringify(o)); };
  if (req.method === 'GET') return setTimeout(() => send({ ok: true, value: FAKE.value, updatedAt: FAKE.updatedAt }), FAKE.delay);
  let body = ''; req.on('data', c => body += c); req.on('end', () => setTimeout(() => {
    const b = JSON.parse(body); FAKE.posts++;
    if (!b.force) {
      if (FAKE.updatedAt && b.updatedAt < FAKE.updatedAt) return send({ ok: false, code: 'stale' });
      if (FAKE.value && b.value.length < FAKE.value.length * 0.6) return send({ ok: false, code: 'shrink' });
      const o = txCount(FAKE.value), n = txCount(b.value);
      if (o >= 10 && n < o * 0.8) return send({ ok: false, code: 'shrink' });
    }
    FAKE.value = b.value; FAKE.updatedAt = b.updatedAt; send({ ok: true });
  }, FAKE.postDelay));
}

// سيرفر صغير للملفات (عشان localStorage و Service Worker يشتغلوا زي الحقيقة)
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/exec') return fakeSheet(req, res);
  const file = path.join(ROOT, p === '/' ? 'index.html' : p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const URL_ = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});

let passed = 0, failed = 0;
async function test(name, fn) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.clock.install({ time: NOW });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  try {
    await page.goto(URL_);
    // الاختبارات القديمة بتعتمد على "بتستهلك كام في الشهر" لما مفيش بيانات — فبنشغّل التقدير فيها
    await page.evaluate(() => { S.settings.realOnly = false; });
    await fn(page);
    assert.deepEqual(errors, [], 'أخطاء جافاسكريبت في الصفحة');
    console.log('  ✅', name); passed++;
  } catch (e) {
    console.log('  ❌', name, '\n     ', e.message.split('\n').slice(0, 14).join('\n      ')); failed++;
  }
  await ctx.close();
}
const ev = (page, fn, arg) => page.evaluate(fn, arg);
const fill = (page, n, v) => page.fill(`#sheetBody [name="${n}"]`, String(v));
// يدوس حفظ ويستنى الشاشة تتقفل (أو ثانية لو فضلت مفتوحة بسبب تحقق)
const submit = async page => {
  await page.click('#sheetBody button[type=submit]');
  await page.waitForFunction(() => !document.querySelector('#sheetWrap').classList.contains('open'), null, { timeout: 1000 }).catch(() => {});
  await page.waitForTimeout(30);
};

console.log('بيتي — اختبارات\n');

await test('الصفحة بتفتح والقيم الافتراضية سليمة', async page => {
  assert.equal(await page.title(), 'بيتي — ميزانية البيت');
  const s = await ev(page, () => ({ wallets: S.wallets.length, cats: S.cats.length, cycle: S.settings.cycleDay }));
  assert.deepEqual(s, { wallets: 1, cats: 13, cycle: 1 });
});

await test('التحقق من الأرقام: بيرفض الحروف والسالب ويقبل الأرقام العربي', async page => {
  await page.click('.fab');
  await fill(page, 'amount', '5abc'); await submit(page);
  assert.equal(await ev(page, () => S.tx.length), 0, 'اتسجل رقم فيه حروف');
  await fill(page, 'amount', '-5'); await submit(page);
  assert.equal(await ev(page, () => S.tx.length), 0, 'اتسجل رقم سالب');
  await fill(page, 'amount', '١٬٥٠٠'); await submit(page);
  assert.equal(await ev(page, () => S.tx[0].amount), 1500);
});

await test('الرصيد = الجرد + الدخل − المصروف، والمرتب المتوقع مش رصيد', async page => {
  const r = await ev(page, () => {
    S.incomes.push({ id: 'i1', name: 'المرتب', amount: 15000, day: 1 });
    S.cashCounts.push({ id: 'c', ts: 1, date: '2026-10-08', amount: 5000 });
    S.tx.push({ id: 'e', ts: 2, type: 'exp', cat: 'food', amount: 100, date: '2026-10-09' });
    save();
    const a = cashBalance().value;
    S.tx.push({ id: 's', ts: 3, type: 'inc', incomeId: 'i1', amount: 15000, date: '2026-10-09' }); save();
    return [a, cashBalance().value];
  });
  assert.deepEqual(r, [4900, 19900]);
});

await test('معدل الاستهلاك بيتعلم من الجرد، والعبوة بتتحول صح', async page => {
  const r = await ev(page, () => {
    ACT.seedItems();
    const rz = S.items.find(i => i.name === 'رز');            // KG، كيس = 1
    S.counts.push({ id: 'a', ts: 1, itemId: rz.id, date: '2026-09-19', qty: 10 });
    S.tx.push({ id: 'b', ts: 2, type: 'exp', cat: 'house', itemId: rz.id, qty: 5, amount: 190, date: '2026-09-29' });
    S.counts.push({ id: 'c', ts: 3, itemId: rz.id, date: '2026-10-09', qty: 7 });
    const mk = S.items.find(i => i.name === 'مكرونة');        // KG، كيس = 0.45
    mk.monthly = 10 * 0.45; mk.price = 15 / 0.45;
    S.counts.push({ id: 'd', ts: 4, itemId: mk.id, date: '2026-10-09', qty: 0.9 });
    save();
    const x = shopList().find(s => s.it.id === mk.id);
    return { rice: Math.round(learnedDaily(rz) * 30), buy: qtyPlain(mk, x.qty).replace(/[\u2066\u2069]/g, ''), cost: Math.round(x.cost) };
  });
  assert.deepEqual(r, { rice: 12, buy: '9 كيس (4.05 KG)', cost: 135 });
});

await test('الجرد: البحث بيخبّي الباقي من غير ما يمسح اللي اتكتب، والفاضي ما بيتحفظش', async page => {
  await ev(page, () => { ACT.seedItems(); save(); ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'jard' }); });
  const rz = await ev(page, () => S.items.find(i => i.name === 'رز').id);
  await page.fill(`#jardForm input[data-item="${rz}"]`, '3');
  const shown = () => ev(page, () => [...document.querySelectorAll('#jardForm .jard-row')].filter(r => r.offsetParent).map(r => r.dataset.nm));
  await page.fill('[data-q="jard"]', 'مكرونه');
  assert.deepEqual(await shown(), ['مكرونة']);
  await page.fill('[data-q="jard"]', 'حاجة مش موجودة');
  assert.deepEqual([(await shown()).length, await page.isVisible('[data-qnone="jard"]')], [0, true]);
  await page.fill('[data-q="jard"]', '');
  assert.equal((await shown()).length, await ev(page, () => S.items.length));
  await page.fill('[data-q="jard"]', 'مكرونة');
  await page.click('[data-act="saveJard"]');
  assert.deepEqual(await ev(page, () => S.counts.map(c => [byId(S.items, c.itemId).name, c.qty])), [['رز', 3]]);
});

await test('الجرد: اللي بيتكتب بيفضل لو خرجت، وقبل الحفظ بيسألك عن الفاضي اللي ممكن يكون خلص', async page => {
  const ids = await ev(page, () => {
    ACT.seedItems();
    const [a, b, c] = S.items;
    S.counts.push({ id: 'x1', ts: 1, itemId: a.id, date: '2026-10-05', qty: 5 }, { id: 'x2', ts: 2, itemId: b.id, date: '2026-10-05', qty: 5 });
    save(); ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'jard' });
    return [a.id, b.id, c.id];
  });
  await page.fill(`#jardForm input[data-item="${ids[2]}"]`, '4');
  await ev(page, () => { ACT.tab({ tab: 'home' }); ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'jard' }); });
  assert.equal(await page.inputValue(`#jardForm input[data-item="${ids[2]}"]`), '4', 'الرقم اتمسح لما خرجت ورجعت');
  // صنف جديد من جوه الجرد: الأرقام اللي اتكتبت ما بتضيعش، والصنف اللي اتعدّ وهو بيتضاف ما يتسألش عنه
  await page.fill('[data-q="jard"]', 'تونة');
  await page.click('[data-qnone="jard"] [data-act="itemNew"]');
  assert.equal(await page.inputValue('#sheetBody [name="name"]'), 'تونة');
  await fill(page, 'stock', '3'); await submit(page);
  assert.equal(await page.inputValue(`#jardForm input[data-item="${ids[2]}"]`), '4', 'الرقم اتمسح بعد إضافة صنف');
  assert.equal(await page.inputValue('[data-q="jard"]'), '');
  // الدوس على اسم الصنف بيفتح تعديله، والأرقام برضه ما بتضيعش
  await page.click(`#jardForm .jard-row:has(input[data-item="${ids[2]}"]) .nm`);
  assert.equal(await page.inputValue('#sheetBody [name="name"]'), await ev(page, id => byId(S.items, id).name, ids[2]));
  await submit(page);
  assert.equal(await page.inputValue(`#jardForm input[data-item="${ids[2]}"]`), '4', 'الرقم اتمسح بعد تعديل صنف');
  await page.click('[data-act="saveJard"]');
  // a و b عندهم جرد قديم ومتسابوا فاضيين → بيظهروا في السؤال
  const asked = await ev(page, () => [...document.querySelectorAll('#sheetBody input[type=checkbox]')].map(x => x.name));
  assert.deepEqual(asked, ['z_' + ids[0], 'z_' + ids[1]]);
  await page.check(`#sheetBody [name="z_${ids[1]}"]`); await submit(page);
  const r = await ev(page, () => ({ c: S.counts.filter(c => !c.id.startsWith('x') && byId(S.items, c.itemId).name !== 'تونة').map(c => [c.itemId, c.qty]), draft: localStorage.getItem(JDRAFT_KEY) }));
  // الجرد بالمقياس (KG / L / PCS) افتراضيًا — زي ما بتجرد فعلًا
  assert.deepEqual(r, { c: [[ids[2], 4], [ids[1], 0]], draft: null });
});

await test('الأصناف: البحث بيفضل شغال بعد تعديل صنف', async page => {
  await ev(page, () => { ACT.seedItems(); save(); ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'items' }); });
  const shown = () => ev(page, () => [...document.querySelectorAll('.itbl-r[data-nm]')].filter(r => r.offsetParent).map(r => r.dataset.nm));
  await page.fill('[data-q="items"]', 'رز');
  assert.deepEqual(await shown(), ['رز']);
  await page.click('.itbl-r[data-nm="رز"]'); await submit(page);
  assert.deepEqual([await shown(), await page.inputValue('[data-q="items"]')], [['رز'], 'رز']);
  await page.fill('[data-q="items"]', '');
  assert.equal((await shown()).length, await ev(page, () => S.items.length));
});

await test('سجّل شراء: تختار اشتريته بإيه، والعبوة الجديدة بتتحفظ للصنف', async page => {
  await ev(page, () => { S.items.push({ id: 'tn', name: 'تونة', group: 'تموين', base: 'PCS', monthly: 4, price: 0 }); save(); });
  const buys = () => ev(page, () => S.tx.filter(t => t.itemId === 'tn').map(t => [t.qty, t.amount]));
  // صنف من غير عبوة: يشتري بكرتونة (فيها 12) من غير ما تبقى الأساسية
  await ev(page, () => buyItem('tn'));
  await page.selectOption('#sheetBody [name="bu"]', '__new');
  await page.selectOption('#sheetBody [name="npu"]', 'كرتونة');
  await fill(page, 'npf', 12); await page.uncheck('#sheetBody [name="main"]');
  await fill(page, 'qty', 2); await fill(page, 'amount', 960);
  assert.match(await page.textContent('#sheetBody [data-bl-l="conv"]'), /2 كرتونة = 24/);
  await submit(page);
  assert.deepEqual(await buys(), [[24, 960]]);
  assert.deepEqual(await ev(page, () => [byId(S.items, 'tn').pu, byId(S.items, 'tn').alt]), [undefined, [{ pu: 'كرتونة', pf: 12 }]]);
  // المرة الجاية الكرتونة موجودة في الاختيارات
  await ev(page, () => buyItem('tn'));
  const opts = await ev(page, () => [...document.querySelectorAll('#sheetBody [name="bu"] option')].map(o => o.textContent));
  assert.deepEqual(opts.slice(0, 2), ['كرتونة (= 12 PCS)', 'PCS — قطعة']);
  await page.selectOption('#sheetBody [name="bu"]', 'base'); await fill(page, 'qty', 3); await fill(page, 'amount', 120); await submit(page);
  assert.deepEqual(await buys(), [[24, 960], [3, 120]]);
  // وفي "كذا حاجة" تقدر تختار الوحدة برضه
  await page.click('.fab'); await page.click('#sheetBody [data-act="qaMulti"]');
  await page.selectOption('#mlines .ml-row:first-child [data-f="cat"]', 'house');
  await page.selectOption('#mlines .ml-row:first-child [data-f="item"]', 'tn');
  await page.fill('#mlines .ml-row:first-child [data-f="amount"]', '480');
  await page.fill('#mlines .ml-row:first-child [data-f="qty"]', '1');
  await page.selectOption('#mlines .ml-row:first-child [data-f="unit"]', 'alt0');
  await submit(page);
  assert.deepEqual((await buys()).at(-1), [12, 480]);
  // علبة بحجم تاني بنفس اسم العبوة الأساسية بتتحفظ برضه
  await ev(page, () => { const it = byId(S.items, 'tn'); it.pu = 'علبة'; it.pf = 3; save(); buyItem('tn'); });
  await page.selectOption('#sheetBody [name="bu"]', '__new'); await page.selectOption('#sheetBody [name="npu"]', 'علبة');
  await fill(page, 'npf', 1); await fill(page, 'qty', 1); await fill(page, 'amount', 40); await submit(page);
  assert.deepEqual(await ev(page, () => itemUnits(byId(S.items, 'tn')).map(u => unitShort(byId(S.items, 'tn'), u))), ['علبة 3', 'كرتونة', 'علبة 1', 'PCS']);
});

await test('جركن بحجم مختلف للمرة دي بس، و"خلص" بضغطة واحدة ويترجع', async page => {
  await ev(page, () => { S.items.push({ id: 'sb', name: 'صابون سايل', group: 'منظفات', base: 'L', pu: 'جركن', pf: 4, monthly: 2, price: 30 });
    S.counts.push({ id: 'c0', ts: 1, itemId: 'sb', date: '2026-10-01', qty: 6 }); save(); buyItem('sb'); });
  assert.equal(await page.inputValue('#sheetBody [name="npf"]'), '4');
  await fill(page, 'npf', '4.6'); await fill(page, 'qty', 1); await fill(page, 'amount', 150);
  assert.match(await page.textContent('#sheetBody [data-bl-l="sizeNote"]'), /للمرة دي بس/);
  await submit(page);
  assert.deepEqual(await ev(page, () => [S.tx.at(-1).qty, byId(S.items, 'sb').pf, (byId(S.items, 'sb').alt || []).length]), [4.6, 4, 0]);
  // خلص من قايمة الأصناف
  await ev(page, () => { ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'items' }); ACT.itemView({ v: 'group' }); });
  await page.click('.list-item[data-id="sb"] [data-act="itemOut"]');
  // اتشرى النهارده → بيسأل: خلص بعد ما اشتريت (الجركن كله خلص)
  await page.click('#sheetBody input[name="when"][value="after"] + .evopt'); await submit(page);
  assert.match(await page.textContent('#toast'), /صابون سايل: من آخر جرد \(8 يوم\)/);
  assert.equal(await ev(page, () => estStock(byId(S.items, 'sb'))), 0);
  assert.ok(await ev(page, () => shopList().find(x => x.it.id === 'sb').qty > 0), 'لازم يدخل قايمة الشراء');
  await page.click('#undoBar [data-act="undo"]');
  assert.ok(await ev(page, () => estStock(byId(S.items, 'sb')) > 0 && S.tomb.length === 1), 'التراجع لازم يرجّعه ويعلّم على الجرد اللي اتشال');
});

await test('ترتيب الأصناف حسب الإتاحة: اللي خلص الأول وبعده اللي هيخلص', async page => {
  const order = await ev(page, () => {
    S.items.push({ id: 'a', name: 'كتير', group: 'ج1', base: 'PCS', monthly: 30 }, { id: 'b', name: 'خلصان', group: 'ج2', base: 'PCS', monthly: 30 },
      { id: 'c', name: 'قرب', group: 'ج1', base: 'PCS', monthly: 30 }, { id: 'd', name: 'مش متجرد', group: 'ج2', base: 'PCS', monthly: 30 });
    S.counts.push({ id: 'k1', ts: 1, itemId: 'a', date: '2026-10-09', qty: 40 }, { id: 'k2', ts: 2, itemId: 'b', date: '2026-10-09', qty: 0 },
      { id: 'k3', ts: 3, itemId: 'c', date: '2026-10-09', qty: 3 });
    save(); ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'items' }); ACT.itemView({ v: 'avail' });
    return [...document.querySelectorAll('.list-item[data-nm]')].map(r => r.dataset.nm);
  });
  assert.deepEqual(order, ['خلصان', 'قرب', 'كتير', 'مش متجرد']);
  await page.fill('[data-q="items"]', 'ج2');   // البحث بالمجموعة شغال في القايمة الواحدة برضه
  assert.deepEqual(await ev(page, () => [...document.querySelectorAll('.list-item[data-nm]')].filter(r => r.offsetParent).map(r => r.dataset.nm)), ['خلصان', 'مش متجرد']);
});

await test('جدول الأصناف: الفعلي (آخر جرد + اللي اتشرى بعده) جنب المتوقع، الترتيب بالعناوين، والفلتر بالمجموعة', async page => {
  const r = await ev(page, () => {
    S.items.push({ id: 'z', name: 'زبادي', group: 'ألبان', base: 'PCS', pu: 'علبة', pf: 6, monthly: 30 },
      { id: 'b', name: 'بصل', group: 'خضار', base: 'KG', monthly: 9 }, { id: 'n', name: 'نشا', group: 'تموين', base: 'KG' });
    S.counts.push({ id: 'k1', ts: Date.parse('2026-10-05T10:00:00'), itemId: 'z', date: '2026-10-05', qty: 6 },
      { id: 'k2', ts: Date.parse('2026-10-08T10:00:00'), itemId: 'b', date: '2026-10-08', qty: 3 });
    S.tx.push({ id: 't1', ts: Date.parse('2026-10-07T10:00:00'), type: 'exp', cat: 'house', itemId: 'z', qty: 6, amount: 100, date: '2026-10-07' });
    save(); ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'items' });
    const rows = () => [...document.querySelectorAll('.itbl-r')].map(x => x.dataset.nm);
    const z = document.querySelector('.itbl-r[data-id="z"]').innerText;
    const out = { def: rows(), z };
    ACT.itblSort({ v: 'name' }); out.name = rows();
    ACT.itblSort({ v: 'name' }); out.nameDesc = rows();
    ACT.itblGroup({ v: 'خضار' }); out.veg = rows();
    ACT.itblGroup({ v: '' }); ACT.itblSort({ v: 'est' });
    return out;
  });
  assert.ok(/2 علبة/.test(r.z) && /من 4 يوم \+ شراء/.test(r.z), r.z);   // فعلي: 6 + 6 = 12 قطعة = 2 علبة
  assert.ok(/1\.33 علبة/.test(r.z) && /[78] يوم/.test(r.z), r.z);        // متوقع: 12 − 4 يوم × قطعة = 8 قطع = 1.33 علبة، يكفي حوالي 8 يوم
  assert.deepEqual(r.def, ['زبادي', 'بصل', 'نشا']);                        // بالمتوقع: اللي هيخلص الأول فوق (8 ثم 9 يوم)، واللي ملوش رقم تحت
  assert.deepEqual(r.name, ['بصل', 'زبادي', 'نشا']);
  assert.deepEqual(r.nameDesc, ['نشا', 'زبادي', 'بصل']);
  assert.deepEqual(r.veg, ['بصل']);
});

await test('المفروض خلص من الحسبة بس (جبنة لسه نص كيلو): "لسه زي ما هو" بيسجّل جرد بالفعلي ويشيله من "خلص"', async page => {
  await ev(page, () => {
    S.items.push({ id: 'm', name: 'جبنة رومي', group: 'ألبان', base: 'KG', monthly: 6, price: 400 });
    S.counts.push({ id: 'k', ts: Date.parse('2026-10-01T10:00:00'), itemId: 'm', date: '2026-10-01', qty: 0.5 });
    save(); ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'items' }); ACT.itemView({ v: 'table' });
  });
  assert.equal(await ev(page, () => estStock(byId(S.items, 'm'))), 0);
  assert.ok(await ev(page, () => shopList().find(x => x.it.id === 'm').guessOut));
  const cell = (await page.textContent('.itbl-r[data-id="m"]')).replace(/[\u2066\u2069]/g, '');
  assert.ok(/المفروض خلص/.test(cell) && /لسه/.test(cell), cell);
  await page.click('.itbl-r[data-id="m"] [data-act="itemSame"]');
  const r = await ev(page, () => [estStock(byId(S.items, 'm')), S.counts.filter(c => c.itemId === 'm').map(c => [c.date, c.qty]), shopList().find(x => x.it.id === 'm').guessOut]);
  assert.ok(r[0] > 0.49, String(r[0]));
  assert.deepEqual(r[1], [['2026-10-01', 0.5], ['2026-10-09', 0.5]]);
  assert.equal(r[2], false);
  assert.equal(await page.$('#sheetBody.open, .sheet.open'), null);   // ما فتحش الصنف (الزرار جوه الصف)
});

await test('بيتاكل على مرات (لحمة): الموجود يفضل زي آخر جرد + الشراء، و"استخدمت" بتنقّص، والمعدل لسه بيتحسب', async page => {
  const r = await ev(page, () => {
    S.items.push({ id: 'm', name: 'لحمة', group: 'لحوم', base: 'KG', monthly: 6, price: 400 }, { id: 'z', name: 'زيت', group: 'تموين', base: 'L', monthly: 6, price: 60 });
    S.counts.push({ id: 'k', ts: Date.parse('2026-09-20T10:00:00'), itemId: 'm', date: '2026-09-20', qty: 2 }, { id: 'k2', ts: Date.parse('2026-10-01T10:00:00'), itemId: 'm', date: '2026-10-01', qty: 0.5 },
      { id: 'kz', ts: Date.parse('2026-10-01T10:00:00'), itemId: 'z', date: '2026-10-01', qty: 0.5 });
    S.tx.push({ id: 'b', ts: Date.parse('2026-10-03T10:00:00'), type: 'exp', cat: 'house', itemId: 'm', qty: 1, amount: 400, date: '2026-10-03' });
    save(); EPOCH++;
    return [isLumpy(byId(S.items, 'm')), isLumpy(byId(S.items, 'z')), estStock(byId(S.items, 'm')), estStock(byId(S.items, 'z')), dailyRate(byId(S.items, 'm')).src, shopList().find(x => x.it.id === 'm').guessOut];
  });
  assert.deepEqual(r, [true, false, 1.5, 0, 'learned', false]);   // 0.5 + 1 من غير طرح؛ الزيت العادي اتطرح لحد ما خلص
  await ev(page, () => useItem('m'));
  await page.click('#sheetBody [data-act="useQuick"][data-q="0.5"]'); await submit(page);
  assert.deepEqual(await ev(page, () => [estStock(byId(S.items, 'm')), S.counts.filter(c => c.itemId === 'm').at(-1).qty]), [1, 1]);
  // تقدر تقفلها من شاشة الصنف
  await ev(page, () => itemForm('m'));
  await page.evaluate(() => document.querySelectorAll('#sheetBody details').forEach(d => d.open = true));
  assert.equal(await page.isChecked('#sheetBody [name="lumpy"]'), true);
  await page.uncheck('#sheetBody [name="lumpy"]'); await submit(page);
  assert.deepEqual(await ev(page, () => [byId(S.items, 'm').lumpy, isLumpy(byId(S.items, 'm'))]), [false, false]);
});

await test('جرد سريع على الرئيسية: بيختار اللي محتاج تأكيد، ودوسة واحدة بتسجّل جرد وتشيله من القايمة', async page => {
  await ev(page, () => {
    const D = s => Date.parse(s);
    S.items.push({ id: 'g', name: 'جبنة', group: 'ألبان', base: 'KG', monthly: 6 },      // الحسبة بتقول خلص
      { id: 'm', name: 'فراخ', group: 'لحوم', base: 'KG', monthly: 4 },                   // على مرات وبقاله أسبوع
      { id: 's', name: 'سكر', group: 'تموين', base: 'KG', monthly: 3 },                   // قرب يخلص
      { id: 'n', name: 'نشا', group: 'تموين', base: 'KG' },                               // ما اتجردش
      { id: 'ok', name: 'رز', group: 'تموين', base: 'KG', monthly: 3 });                  // لسه متجرد امبارح
    S.counts.push({ id: 'c1', ts: D('2026-10-01T10:00:00'), itemId: 'g', date: '2026-10-01', qty: 0.5 }, { id: 'c2', ts: D('2026-10-01T10:00:00'), itemId: 'm', date: '2026-10-01', qty: 2 },
      { id: 'c3', ts: D('2026-10-04T10:00:00'), itemId: 's', date: '2026-10-04', qty: 0.7 }, { id: 'c4', ts: D('2026-10-08T10:00:00'), itemId: 'ok', date: '2026-10-08', qty: 5 });
    save(); ACT.tab({ tab: 'home' });
  });
  const rows = () => page.$$eval('[data-l="quickCheck"] .qc-row', a => a.map(r => r.dataset.qc + ':' + r.dataset.why));
  assert.deepEqual(await rows(), ['g:guess', 'm:lumpy', 's:soon', 'n:never']);
  await page.click('.qc-row[data-qc="s"] [data-act="itemConfirm"]');            // "صح": جرد بالمتوقع
  const c = await ev(page, () => S.counts.filter(x => x.itemId === 's').map(x => [x.date, x.qty]));
  assert.equal(c.length, 2); assert.equal(c[1][0], '2026-10-09'); assert.ok(c[1][1] > 0.1 && c[1][1] < 0.3, String(c[1][1]));
  await page.click('.qc-row[data-qc="g"] [data-act="itemSame"]');               // "لسه": جرد بالفعلي
  await page.click('.qc-row[data-qc="m"] [data-act="itemOut"]');                // خلص
  assert.deepEqual(await rows(), ['n:never']);
  assert.deepEqual(await ev(page, () => [estStock(byId(S.items, 'g')), estStock(byId(S.items, 'm'))]), [0.5, 0]);
  await page.click('[data-act="qcHide"]');
  assert.equal(await page.$('[data-l="quickCheck"]'), null);
});

await test('كمّل الأسعار: الأصناف اللي من غير سعر في شاشة واحدة، والسعر بيتحفظ بالعبوة', async page => {
  await ev(page, () => {
    S.items.push({ id: 'a', name: 'زبادي', group: 'ألبان', base: 'PCS', pu: 'علبة', pf: 6 }, { id: 'b', name: 'رز', group: 'تموين', base: 'KG' }, { id: 'c', name: 'سكر', group: 'تموين', base: 'KG', price: 30 });
    save(); ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'items' });
  });
  assert.match(await page.textContent('[data-act="pricesForm"]'), /2/);
  await page.click('[data-act="pricesForm"]');
  assert.equal(await page.$('#sheetBody [name="p_c"]'), null);        // اللي ليه سعر مش في الشاشة
  await fill(page, 'p_a', 18); await submit(page);                     // الرز اتساب فاضي
  assert.deepEqual(await ev(page, () => [byId(S.items, 'a').price, byId(S.items, 'b').price || 0]), [3, 0]);   // 18 للعلبة = 3 للقطعة
});

await test('جدول الأصناف: زرار "خلص" في الصف من غير ما تفتح الصنف', async page => {
  await ev(page, () => {
    S.items.push({ id: 'a', name: 'سكر', group: 'تموين', base: 'KG', monthly: 3 });
    S.counts.push({ id: 'c', ts: Date.parse('2026-10-08T10:00:00'), itemId: 'a', date: '2026-10-08', qty: 2 });
    save(); ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'items' }); ACT.itemView({ v: 'table' });
  });
  await page.click('.itbl-r[data-id="a"] .itbl-out');
  assert.equal(await ev(page, () => estStock(byId(S.items, 'a'))), 0);
  assert.equal(await page.$('.itbl-r[data-id="a"] .itbl-out'), null);
  assert.equal(await page.isVisible('#sheetBody [data-act="buyItem"]'), false);   // ما فتحش شاشة الصنف
});

await test('السعر حسب المكان: آخر سعر في كل مكان، و"أرخص في" في قايمة الشراء، والمكان بيتسجّل مع الشراء', async page => {
  await ev(page, () => {
    const D = s => Date.parse(s);
    S.items.push({ id: 'a', name: 'زيت', group: 'تموين', base: 'L', pu: 'زجاجة', pf: 1, monthly: 8, price: 100 });
    S.tx.push({ id: 't1', ts: D('2026-09-10T10:00:00'), grp: 'g1', type: 'exp', cat: 'house', itemId: 'a', qty: 1, amount: 110, date: '2026-09-10', note: 'زيت — العثيم' },
      { id: 't2', ts: D('2026-09-20T10:00:00'), grp: 'g2', type: 'exp', cat: 'house', itemId: 'a', qty: 2, amount: 180, date: '2026-09-20', note: 'زيت — كارفور' },
      { id: 't3', ts: D('2026-10-01T10:00:00'), type: 'exp', cat: 'house', itemId: 'a', qty: 1, amount: 100, date: '2026-10-01', note: 'زيت — عرض' });   // ملاحظة مش مكان
    S.counts.push({ id: 'c', ts: D('2026-10-08T10:00:00'), itemId: 'a', date: '2026-10-08', qty: 0 });
    save(); buyItem('a');
  });
  assert.deepEqual(await ev(page, () => placePrices(byId(S.items, 'a')).map(x => [x.place, x.p])), [['كارفور', 90], ['العثيم', 110]]);
  await fill(page, 'qty', 1); await fill(page, 'amount', 85); await fill(page, 'place', 'هايبر'); await submit(page);
  assert.equal(await ev(page, () => S.tx.at(-1).place), 'هايبر');
  assert.equal(await ev(page, () => placePrices(byId(S.items, 'a'))[0].place), 'هايبر');
  await ev(page, () => { S.counts.push({ id: 'c9', ts: Date.now() + 5, itemId: 'a', date: todayS(), qty: 0 }); save(); ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'shop' }); });
  assert.match(await page.textContent('.cheap-hint'), /أرخص في هايبر/);
});

await test('نقل شراء لصنف جديد (منتج تاني اتسجل بنفس الاسم) ودمج صنفين: الأسعار بتتحسب من جديد والتراجع شغال', async page => {
  await ev(page, () => {
    const D = s => Date.parse(s);
    S.items.push({ id: 'n', name: 'نستو', group: 'ألبان', base: 'PCS', pu: 'علبة', pf: 16, price: 4 }, { id: 'k', name: 'كيري', group: 'ألبان', base: 'PCS', price: 5 }, { id: 'kg', name: 'رز', group: 'تموين', base: 'KG' });
    S.tx.push({ id: 'p1', ts: D('2026-09-11T10:00:00'), type: 'exp', cat: 'house', itemId: 'n', qty: 16, amount: 70, date: '2026-09-11', note: 'نستو' },
      { id: 'p2', ts: D('2026-10-02T10:00:00'), type: 'exp', cat: 'house', itemId: 'n', qty: 16, amount: 191, date: '2026-10-02', note: 'نستو — العثيم' });
    S.counts.push({ id: 'ck', ts: D('2026-10-05T10:00:00'), itemId: 'k', date: '2026-10-05', qty: 3 });
    byId(S.items, 'n').price = 191 / 16; save(); moveBuy('p2');
  });
  assert.deepEqual(await page.$$eval('#sheetBody [name="to"] option', a => a.map(o => o.textContent)), ['➕ صنف جديد…', 'كيري']);   // نفس المقياس بس
  await fill(page, 'nname', 'جبنة مثلثات'); await submit(page);
  const r = await ev(page, () => { const d = S.items.find(i => i.name === 'جبنة مثلثات'), t = byId(S.tx, 'p2'); return [t.itemId === d.id, t.note, d.pf, +d.price.toFixed(3), +byId(S.items, 'n').price.toFixed(3), itemBuys(byId(S.items, 'n')).length]; });
  assert.deepEqual(r, [true, 'جبنة مثلثات — العثيم', 16, 11.938, 4.375, 1]);
  // دمج كيري في نستو: مشترياته تتنقل، وهو وجرده يتمسحوا
  await ev(page, () => { S.tx.push({ id: 'p3', ts: Date.now(), type: 'exp', cat: 'house', itemId: 'k', qty: 8, amount: 40, date: todayS(), note: 'كيري' }); save(); mergeItemForm('k'); });
  await page.selectOption('#sheetBody [name="to"]', 'n'); await submit(page);
  assert.deepEqual(await ev(page, () => [!!byId(S.items, 'k'), S.counts.some(c => c.itemId === 'k'), byId(S.tx, 'p3').itemId, byId(S.tx, 'p3').note, byId(S.items, 'n').price, S.tomb.length >= 2]), [false, false, 'n', 'نستو', 5, true]);
  await page.click('#undoBar [data-act="undo"]');
  assert.deepEqual(await ev(page, () => [!!byId(S.items, 'k'), byId(S.tx, 'p3').itemId]), [true, 'k']);
});

await test('خطة واقعية للأهداف: تقدر تحوّش كام فعلًا، ومواعيد واقعية هدف ورا هدف، وتطبيقها', async page => {
  const R = await ev(page, () => {
    S.incomes.push({ id: 'i', name: 'مرتب', amount: 20000, day: 1 });
    S.bills.push({ id: 'b', name: 'إيجار', amount: 5000, day: 5 });
    // سبتمبر: مصروف يومي 9000
    for(let d = 1; d <= 30; d++) S.tx.push({ id: 'x' + d, ts: d, type: 'exp', cat: 'food', amount: 300, date: '2026-09-' + String(d).padStart(2, '0') });
    S.goals.push({ id: 'g1', name: 'عربية', icon: '🚗', target: 120000, deadline: '2027-09', initial: 0 }, { id: 'g2', name: 'عمرة', icon: '🕋', target: 18000, deadline: '2026-12', initial: 0 });
    save(); EPOCH++; const R = goalsReality();
    return { cap: R.cap, daily: R.daily, fixed: R.fixed, asked: Math.round(R.asked), ok: R.ok, rows: R.rows.map(x => [x.g.id, x.start, x.end, x.late]) };
  });
  // 20000 − 5000 − 9000 = 6000 في الشهر؛ العمرة الأول (3 شهور) وبعدها العربية (20 شهر)
  assert.deepEqual([R.cap, R.daily, R.fixed, R.ok], [6000, 9000, 5000, false]);
  assert.deepEqual(R.rows, [['g2', '2026-10', '2026-12', false], ['g1', '2027-01', '2028-08', true]]);
  await ev(page, () => ACT.tab({ tab: 'goals' }));
  assert.match(await page.textContent('[data-l="reality"]'), /6,000/);
  await page.click('[data-act="goalsApplyReality"]');
  assert.deepEqual(await ev(page, () => S.goals.map(g => [g.id, g.start || '', g.deadline])), [['g1', '2027-01', '2028-08'], ['g2', '', '2026-12']]);
  assert.equal(await ev(page, () => { EPOCH++; return goalsReality().rows.every(x => !x.late); }), true);
});

await test('الرئيسية: رسم صرف آخر 7 أيام، واللي عدّى المسموح متعلّم', async page => {
  await ev(page, () => {
    S.incomes.push({ id: 'i', name: 'مرتب', amount: 9300, day: 1 });
    S.tx.push({ id: 'a', ts: 1, type: 'exp', cat: 'food', amount: 100, date: '2026-10-07' }, { id: 'b', ts: 2, type: 'exp', cat: 'food', amount: 900, date: '2026-10-08' },
      { id: 'h', ts: 3, type: 'exp', cat: 'house', amount: 5000, date: '2026-10-08' });   // الاستوك مش من المصروف اليومي
    save(); ACT.tab({ tab: 'home' });
  });
  assert.deepEqual(await ev(page, () => last7().map(x => x.v)), [0, 0, 0, 0, 100, 900, 0]);
  assert.equal(await page.$$eval('[data-l="week"] .wk-bars i', a => a.length), 7);
  assert.equal(await page.$$eval('[data-l="week"] .wk-bars i.over', a => a.length), 1);
  assert.equal(await page.$$eval('[data-l="week"] .wk-line', a => a.length), 1);
});

await test('أيقونات موحّدة بدل الإيموجي (من غير ما تبوّظ القوايم)، والشكل "تلقائي" بيمشي مع وضع الموبايل', async page => {
  await ev(page, () => { S.items.push({ id: 'a', name: 'سكر', group: 'تموين', base: 'KG' }); save(); ACT.tab({ tab: 'home' }); });
  await page.waitForTimeout(50);
  assert.ok(await page.$$eval('#view .ico svg', a => a.length) > 3);
  assert.equal(await ev(page, () => /[📈📊📅🛒💰📋🧺]/u.test(document.querySelector('#view').textContent)), false);
  // جوه <option> الإيموجي بيفضل (SVG ما ينفعش هناك)، والرسالة المنبثقة بتتحوّل
  await ev(page, () => buyItem('a'));
  assert.equal(await page.$$eval('#sheetBody option .ico', a => a.length), 0);
  await ev(page, () => { closeSheet(); toast('✔ تمام'); });
  await page.waitForTimeout(50);
  assert.equal(await page.$$eval('#toast .ico', a => a.length), 1);
  // الشكل
  await ev(page, () => ACT.tab({ tab: 'settings' }));
  await page.emulateMedia({ colorScheme: 'dark' });
  assert.equal(await ev(page, () => document.documentElement.dataset.skin), 'glass');     // الافتراضي فاتح حتى لو الموبايل غامق
  await page.click('[data-act="skin"][data-v="auto"]'); await page.waitForTimeout(50);
  assert.deepEqual(await ev(page, () => [document.documentElement.dataset.skin, document.getElementById('skin-glass').disabled]), ['night', true]);
  await page.emulateMedia({ colorScheme: 'light' }); await page.waitForTimeout(150);
  assert.deepEqual(await ev(page, () => [document.documentElement.dataset.skin, document.getElementById('skin-glass').disabled]), ['glass', false]);
});

await test('جرد الفلوس وطلع فرق، وبعدين افتكرت المصروف: يتسجّل "قبل الجرد" والرصيد ما ينقصش مرتين (بالتلات طرق)', async page => {
  const bal = () => ev(page, () => Math.round(cashBalance().value));
  const count = async amt => { await ev(page, () => cashCount()); await fill(page, 'amount', amt); await submit(page); };
  await ev(page, () => { S.cashCounts.push({ id: 'c0', ts: Date.parse('2026-10-08T10:00:00'), date: '2026-10-08', amount: 1000, total: 1000 }); save(); });
  await count(800);                                        // ناقص 200 → "فرق جرد الفلوس" 200
  assert.deepEqual(await ev(page, () => [S.tx.length, S.tx[0].amount, S.tx[0].cashDiff === '-']), [1, 200, true]);
  assert.equal(await bal(), 800);
  // 1) من شاشة التسجيل: العلامة بتحطه قبل الجرد وتخصمه من الفرق
  await ev(page, () => quickAdd());
  await fill(page, 'amount', 120); await page.check('#sheetBody [name="preCount"]'); await submit(page);
  assert.equal(await bal(), 800);
  assert.deepEqual(await ev(page, () => S.tx.map(t => t.amount).sort((a, b) => a - b)), [80, 120]);     // الفرق بقى 80، والمصروف 120 — المجموع زي ما هو
  // 2) سجّله عادي (اتخصم تاني)، وبعدين مسح الفرق: بيسأل ويحطه قبل الجرد
  await ev(page, () => quickAdd());
  await fill(page, 'amount', 80); await submit(page);
  assert.equal(await bal(), 720);
  await ev(page, () => ACT.delTx({ id: S.tx.find(t => t.cashDiff).id }));
  assert.equal(await bal(), 800);
  assert.equal(await ev(page, () => S.tx.some(t => t.cashDiff)), false);
  // 3) اتسجّل بعد الجرد من غير العلامة: تتصلّح من شاشة التعديل
  await ev(page, () => quickAdd());
  await fill(page, 'amount', 50); await submit(page);
  assert.equal(await bal(), 750);
  await ev(page, () => quickAdd({ tx: S.tx.find(t => t.amount === 50) }));
  assert.equal(await page.isChecked('#sheetBody [name="preCount"]'), false);
  await page.check('#sheetBody [name="preCount"]'); await submit(page);
  assert.equal(await bal(), 800);
  // ومصروف جديد فعلًا بعد الجرد لسه بيتخصم عادي
  await ev(page, () => quickAdd());
  await fill(page, 'amount', 30); await submit(page);
  assert.equal(await bal(), 770);
});

await test('خطة الشهر البسيطة: المرتب − الصدقة 2.5% − الثابت واللي اتدفع = المتاح، − المديونية القديمة، − المصاريف بمتوسطك = اللي يفضل', async page => {
  const R = await ev(page, () => {
    const D = s => Date.parse(s);
    S.cats.push({ id: 'cafe', name: 'كافيه', icon: '☕' }, { id: 'work', name: 'مصروفات العمل', icon: '💼' }, { id: 'sad', name: 'صدقات', icon: '🤲' });
    S.incomes.push({ id: 'i', name: 'مرتب', amount: 20000, day: 1 });
    S.bills.push({ id: 'b', name: 'الكهربا', amount: 500, day: 5 });
    S.debts.push({ id: 'd', name: 'سارة', total: 10000, monthly: 1000 }, { id: 'd2', name: 'قديم', total: 3000 });
    // سبتمبر (للمتوسط): كافيه 600، خروجات 300
    S.tx.push({ id: 's1', ts: D('2026-09-05T10:00:00'), type: 'exp', cat: 'cafe', amount: 600, date: '2026-09-05' }, { id: 's2', ts: D('2026-09-06T10:00:00'), type: 'exp', cat: 'fun', amount: 300, date: '2026-09-06' });
    // أكتوبر: الدين الشهري اتدفع + 500 زيادة، ودين قديم 1000 مرة واحدة، صدقة 100، استوك 1500
    S.tx.push({ id: 'p1', ts: D('2026-10-02T10:00:00'), type: 'debt', debtId: 'd', amount: 1500, date: '2026-10-02' }, { id: 'p2', ts: D('2026-10-03T10:00:00'), type: 'debt', debtId: 'd2', amount: 1000, date: '2026-10-03' },
      { id: 'c1', ts: D('2026-10-04T10:00:00'), type: 'exp', cat: 'sad', amount: 100, date: '2026-10-04' }, { id: 'h', ts: D('2026-10-04T11:00:00'), type: 'exp', cat: 'house', amount: 1500, date: '2026-10-04' },
      { id: 'c2', ts: D('2026-10-05T10:00:00'), type: 'exp', cat: 'cafe', amount: 50, date: '2026-10-05' });
    save(); ACT.tab({ tab: 'home' }); const R = simplePlan(summary(VIEW));
    return { fixed: R.fixed.map(x => [x.k, Math.round(x.v)]), avail: Math.round(R.avail), once: R.once.map(x => [x.k, Math.round(x.v)]), after: Math.round(R.afterOnce), flex: R.flex.map(x => x.k), left: Math.round(R.left), sum: Math.round(R.income - [...R.fixed, ...R.once, ...R.flex].reduce((a, x) => a + x.v, 0)) };
  });
  assert.deepEqual(R.fixed.slice(0, 3), [['charity', 500], ['bills', 500], ['debts', 1000]]);   // 2.5% من 20000؛ القسط الشهري بس
  assert.equal(R.fixed[3][0], 'house');
  assert.deepEqual(R.once, [['old', 1500]]);                    // 500 زيادة عن القسط + 1000 دين قديم
  assert.equal(R.after, R.avail - 1500);
  assert.ok(R.flex.includes('cafe') && R.flex.includes('fun'), JSON.stringify(R.flex));
  assert.equal(R.left, R.sum);                                   // السطور بتتجمع بالظبط
  assert.match(await page.textContent('[data-l="simplePlan"]'), /المتاح بعد السداد/);
  // نسبة الصدقة بتتغير
  await ev(page, () => { S.settings.charityPct = 5; save(); });
  assert.equal(await ev(page, () => Math.round(simplePlan(summary(VIEW)).fixed[0].v)), 1000);
  // الحسبة الكاملة لسه موجودة، مقفولة
  assert.equal(await page.$eval('details.plan-full', d => d.open), false);
});

await test('الكميات الصغيرة بالجرام: نص برطمان نسكافيه (47.5 جم) بيتكتب 23.8 جم مش 0.02 KG', async page => {
  const r = await ev(page, () => {
    const it = { id: 'n', name: 'برطمان نسكافيه', group: 'تموين', base: 'KG', pu: 'برطمان', pf: 0.0475 }, z = { id: 'z', name: 'زيت', base: 'L' };
    const strip = x => x.replace(/[⁦⁩]/g, '');
    return [strip(qtyPlain(it, 0.5 * 0.0475)), strip(qtyPlain(it, 0.32 * 0.0475)), strip(qtyPlain(it, 0.0475)), strip(qtyPlain(z, 0.25)), strip(qtyPlain(z, 0.0055)), strip(qtyPlain(z, 0))];
  });
  assert.deepEqual(r, ['0.5 برطمان (23.8 جم)', '0.32 برطمان (15.2 جم)', '1 برطمان (47.5 جم)', '0.25 L', '5.5 مل', '0 L']);
});

await test('سجل الصنف جدول: الكمية بوحدتها + حجم الوحدة + المقابل بالجرام (برطمان نسكافيه وجركن)', async page => {
  await ev(page, () => {
    S.items.push({ id: 'n', name: 'برطمان نسكافيه', group: 'تموين', base: 'KG', pu: 'برطمان', pf: 0.0475 });
    S.counts.push({ id: 'c1', ts: Date.parse('2026-10-01T10:00:00'), itemId: 'n', date: '2026-10-01', qty: 0.5 * 0.0475 },
      { id: 'c2', ts: Date.parse('2026-10-08T10:00:00'), itemId: 'n', date: '2026-10-08', qty: 0.32 * 0.0475 });
    S.tx.push({ id: 'b1', ts: Date.parse('2026-10-05T10:00:00'), type: 'exp', cat: 'house', itemId: 'n', qty: 0.2, amount: 300, date: '2026-10-05', u: { n: 'كيس', f: 0.2 } });
    save(); itemForm('n');
  });
  await page.evaluate(() => document.querySelector('#sheetBody details').open = true);
  const rows = await page.$$eval('[data-l="hist"] .ihist-row', a => a.map(r => [...r.children].slice(2).map(td => td.innerText.replace(/[⁦⁩]/g, '').replace(/\s+/g, ' ').trim())));
  assert.deepEqual(rows, [['0.015', 'KG', '15.2 جم'], ['+1', 'كيس = 0.2 KG', '0.2 KG'], ['0.024', 'KG', '23.8 جم']]);
  assert.match(await page.textContent('[data-l="histBox"]'), /1 برطمان = 47.5 جم/);
});

await test('متوسط المصروف الشهري: كل شهر لوحده من غير الأقساط ومواعيد السداد والمناسبات، والمتوسط على الشهور اللي خلصت', async page => {
  const r = await ev(page, () => {
    const D = s => Date.parse(s);
    S.bills.push({ id: 'b', name: 'كهربا', amount: 500, day: 5 }); S.debts.push({ id: 'd', name: 'سارة', total: 10000, monthly: 2500 });
    S.dues = S.dues || []; S.dues.push({ id: 'u', name: 'عمو صبحي', amount: 10000, date: '2026-09-15', repeat: 0, paidOn: '2026-09-15' });
    S.tx.push(
      { id: 'a1', ts: D('2026-08-05T10:00:00'), type: 'bill', billId: 'b', amount: 500, date: '2026-08-05' }, { id: 'a2', ts: D('2026-08-06T10:00:00'), type: 'exp', cat: 'house', amount: 3000, date: '2026-08-06' },
      { id: 'a3', ts: D('2026-08-07T10:00:00'), type: 'exp', cat: 'food', amount: 1500, date: '2026-08-07' }, { id: 'a4', ts: D('2026-08-08T10:00:00'), type: 'debt', debtId: 'd', amount: 2500, date: '2026-08-08' },
      { id: 's1', ts: D('2026-09-05T10:00:00'), type: 'bill', billId: 'b', amount: 600, date: '2026-09-05' }, { id: 's2', ts: D('2026-09-06T10:00:00'), type: 'exp', cat: 'house', amount: 4000, date: '2026-09-06' },
      { id: 's3', ts: D('2026-09-07T10:00:00'), type: 'exp', cat: 'fun', amount: 900, date: '2026-09-07' }, { id: 's4', ts: D('2026-09-08T10:00:00'), type: 'exp', cat: 'gifts', amount: 700, date: '2026-09-08' },
      { id: 's5', ts: D('2026-09-15T10:00:00'), type: 'bill', dueId: 'u', amount: 10000, date: '2026-09-15' }, { id: 's6', ts: D('2026-09-16T10:00:00'), type: 'save', goalId: 'x', amount: 1000, date: '2026-09-16' },
      { id: 'o1', ts: D('2026-10-02T10:00:00'), type: 'exp', cat: 'food', amount: 400, date: '2026-10-02' });
    save(); ACT.tab({ tab: 'report' });
    return monthlySpendRows().map(m => [m.p.m + 1, m.bills, m.house, m.rest, m.total, m.current]);
  });
  assert.deepEqual(r, [[8, 500, 3000, 1500, 5000, false], [9, 600, 4000, 900, 5500, false], [10, 0, 0, 400, 400, true]]);
  const txt = await page.textContent('[data-l="monthlySpend"]');
  assert.match(txt, /5,250/);                 // (5000 + 5500) ÷ 2 — أكتوبر لسه شغال ومش داخل
  assert.match(txt, /أقساط الديون\s*2,500/); assert.match(txt, /الديون القديمة\s*10,000/); assert.match(txt, /الهدايا\s*700/);
});

await test('الخضار والفاكهة بالأسبوع: قايمة الشراء على قد 7 أيام، والباقي على الشهر، وخطة الشهر لسه للشهر كله', async page => {
  const r = await ev(page, () => {
    S.items.push({ id: 't', name: 'طماطم', group: 'خضار وفاكهة', base: 'KG', monthly: 6, price: 20 }, { id: 'r', name: 'رز', group: 'تموين', base: 'KG', monthly: 6, price: 30 });
    S.counts.push({ id: 'c1', ts: Date.now() - 10, itemId: 't', date: '2026-10-09', qty: 0 }, { id: 'c2', ts: Date.now() - 9, itemId: 'r', date: '2026-10-09', qty: 0 });
    save(); EPOCH++;
    const L = shopList(), q = id => L.find(x => x.it.id === id).qty;
    const month = shopList(23), qm = id => month.find(x => x.it.id === id).qty;
    return [isFresh(byId(S.items, 't')), isFresh(byId(S.items, 'r')), q('t'), q('r'), qm('t'), qm('r')];
  });
  assert.deepEqual(r, [true, false, 1.4, 6.6, 4.6, 4.6]);   // 0.2/يوم × 7 · 0.2 × (30 + 3 احتياطي) · خطة الشهر: 23 يوم للاتنين
  await ev(page, () => { ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'shop' }); });
  await page.click('[data-act="freshDays"][data-n="3"]');
  assert.equal(await ev(page, () => shopList().find(x => x.it.id === 't').qty), 0.6);
  // تكتب عدد الأيام بنفسك، أو كلمة "اسبوعين"
  await page.fill('#freshN', '4'); await page.waitForTimeout(900);
  assert.equal(await ev(page, () => [freshDays(), shopList().find(x => x.it.id === 't').qty].join()), '4,0.8');
  await page.fill('#freshN', 'اسبوعين'); await page.waitForTimeout(900);
  assert.equal(await ev(page, () => freshDays()), 14);
  assert.deepEqual(await ev(page, () => [freshParse('أسبوع'), freshParse('٥'), freshParse('0'), freshParse('كلام')]), [7, 5, 0, 0]);
  // تقفلها لصنف معيّن
  await ev(page, () => itemForm('t'));
  await page.evaluate(() => document.querySelectorAll('#sheetBody details').forEach(d => d.open = true));
  await page.uncheck('#sheetBody [name="fresh"]'); await submit(page);
  assert.equal(await ev(page, () => shopList().find(x => x.it.id === 't').qty), 6.6);
});

await test('أصناف متسجلة مرتين باسمين ("ارز ابيض" و"رز ابيض"): تنبيه بزرار دمج، والدمج بيروح للي عليه حركات أكتر', async page => {
  await ev(page, () => {
    S.items.push({ id: 'a', name: 'ارز ابيض', group: 'تموين', base: 'KG', pu: 'كيس', pf: 1 }, { id: 'b', name: 'رز ابيض', group: 'تموين', base: 'KG', pu: 'كيس', pf: 1, price: 30 },
      { id: 'c', name: 'زيت', group: 'تموين', base: 'L' }, { id: 'd', name: 'الزيت', group: 'تموين', base: 'L' }, { id: 'e', name: 'رز بسمتي', group: 'تموين', base: 'KG' });
    S.counts.push({ id: 'k1', ts: 1, itemId: 'a', date: '2026-10-01', qty: 0.1 }, { id: 'k2', ts: 2, itemId: 'b', date: '2026-10-01', qty: 1 });
    S.tx.push({ id: 't1', ts: 3, type: 'exp', cat: 'house', itemId: 'b', qty: 1, amount: 30, date: '2026-10-05', note: 'رز ابيض' });
    save(); ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'items' });
  });
  // "ارز ابيض" بيتدمج في "رز ابيض" (عليه مشتريات)، و"زيت"/"الزيت" زوج — و"رز بسمتي" لوحده
  assert.deepEqual(await ev(page, () => dupPairs().map(x => [x.drop.id, x.keep.id].sort().join('')).sort()), ['ab', 'cd']);
  assert.deepEqual(await ev(page, () => { const x = dupPairs().find(p => p.keep.id === 'b'); return x && x.drop.id; }), 'a');
  await page.click('[data-l="dups"] [data-act="mergeItemForm"][data-id="a"]');
  assert.equal(await page.inputValue('#sheetBody [name="to"]'), 'b');
  await submit(page);
  assert.deepEqual(await ev(page, () => [!!byId(S.items, 'a'), S.counts.some(c => c.itemId === 'a'), dupPairs().length]), [false, false, 1]);
  // صنف جديد باسم موجود: بيسأل
  let asked = '';
  page.removeAllListeners('dialog'); page.on('dialog', d => { asked = d.message(); d.dismiss(); });
  await ev(page, () => itemForm());
  await fill(page, 'name', 'الرز ابيض'); await page.selectOption('#sheetBody [name="base"]', 'KG'); await submit(page);
  assert.match(asked, /فيه صنف اسمه "رز ابيض"/);
  assert.equal(await ev(page, () => S.items.filter(i => /ابيض/.test(i.name)).length), 1);
});

await test('فرق خزنة: أي فرق في جرد الفلوس بيتسجّل لوحده (عجز = مصروف، زيادة = دخل) من غير ما يسأل، وعدّة تانية في نفس اليوم بتتجمّع في فرق واحد', async page => {
  let asked = 0; page.removeAllListeners('dialog'); page.on('dialog', d => { asked++; d.accept(); });
  const count = async amt => { await ev(page, () => cashCount()); await fill(page, 'amount', amt); await submit(page); };
  const cd = () => ev(page, () => S.tx.filter(t => t.cashDiff).map(t => [t.date, t.type, t.cat, t.cashDiff, t.amount, t.note]));
  await ev(page, () => { S.cashCounts.push({ id: 'c0', ts: Date.parse('2026-10-08T10:00:00'), date: '2026-10-08', amount: 1000, total: 1000 }); save(); });
  await count(1219);
  assert.deepEqual(await cd(), [['2026-10-09', 'inc', 'cashdiff', '+', 219, 'فرق خزنة — زيادة']]);
  // عدّ تاني النهارده وطلع 1000: فرق النهارده كله صفر → مفيش حركة
  await count(1000);
  assert.deepEqual(await cd(), []);
  assert.match(await page.textContent('#toast'), /فرق النهارده كله صفر/);
  // بكرة: 900 → عجز 100 (قصاد آخر عدّة امبارح)
  await page.clock.fastForward('24:00:00');
  await count(900);
  assert.deepEqual(await cd(), [['2026-10-10', 'exp', 'cashdiff', '-', 100, 'فرق خزنة — عجز']]);
  assert.equal(await ev(page, () => Math.round(cashBalance().value)), 900);
  assert.equal(asked, 0);
  assert.equal(await ev(page, () => catOf('cashdiff').name), 'فرق خزنة');
});

await test('فرق خزنة للقديم: "فرق جرد الفلوس" اللي على متنوع بيتنقل، والجرد القديم اللي فرقه ما اتسجلش بيتسجّل (مرة واحدة، ومن غير ما الرصيد يتغيّر)', async page => {
  const r = await ev(page, () => {
    const D = s => Date.parse(s);
    S.cashCounts.push({ id: 'k1', ts: D('2026-10-01T10:00:00'), date: '2026-10-01', amount: 1000, total: 1000 },
      { id: 'k2', ts: D('2026-10-03T10:00:00'), date: '2026-10-03', amount: 700, total: 700 },     // 1000 − 100 مصروف = 900 → عجز 200 متسجل قبل كده على متنوع
      { id: 'k3', ts: D('2026-10-05T10:00:00'), date: '2026-10-05', amount: 919, total: 919 },     // 700 → 919: زيادة 219 ما اتسجلتش
      { id: 'k4', ts: D('2026-10-07T10:00:00'), date: '2026-10-07', amount: 869, total: 869 });    // 919 − 50 = 869: مظبوط
    S.tx.push({ id: 'e1', ts: D('2026-10-02T10:00:00'), type: 'exp', cat: 'food', amount: 100, date: '2026-10-02' },
      { id: 'old', ts: D('2026-10-03T10:00:00') - 9, type: 'exp', cat: 'other', amount: 200, date: '2026-10-03', note: 'فرق جرد الفلوس — مصاريف ما اتسجلتش' },
      { id: 'e2', ts: D('2026-10-06T10:00:00'), type: 'exp', cat: 'food', amount: 50, date: '2026-10-06' });
    const before = Math.round(cashBalance().value);
    const n = cashDiffFix(), n2 = cashDiffFix();
    return { n, n2, before, after: Math.round(cashBalance().value), cd: S.tx.filter(t => t.cashDiff).map(t => [t.id, t.type, t.cat, t.amount, t.note]) };
  });
  assert.deepEqual([r.n, r.n2, r.before, r.after], [2, 0, 869, 869]);
  assert.deepEqual(r.cd, [['old', 'exp', 'cashdiff', 200, 'فرق خزنة — عجز'], ['cd_k3', 'inc', 'cashdiff', 219, 'فرق خزنة — زيادة']]);
  // اللي اتمسح بإيدك ما يرجعش
  await ev(page, () => { save(); ACT.delTx({ id: 'cd_k3' }); });
  assert.equal(await ev(page, () => [cashDiffFix(), !!byId(S.tx, 'cd_k3')].join()), '0,false');
});

await test('قايمة الشراء: تضيف حاجة مش مقترحة (صنف من الاستوك أو حاجة جديدة)، وتتشال لما تسجّل إنك اشتريتها', async page => {
  await ev(page, () => { S.items.push({ id: 'sb', name: 'صابون أطباق', group: 'منظفات', base: 'L', price: 40 }); save(); ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'shop' }); });
  await page.fill('#sxName', 'شاحن موبايل'); await page.fill('#sxQty', '1'); await page.click('[data-act="sxAdd"]');
  await page.fill('#sxName', 'صابون اطباق'); await page.press('#sxName', 'Enter');
  assert.deepEqual(await ev(page, () => S.shopExtra.map(x => [x.name, x.itemId || '', x.qty || ''])), [['شاحن موبايل', '', '1'], ['صابون أطباق', 'sb', '']]);
  await page.fill('#sxName', 'شاحن موبايل'); await page.click('[data-act="sxAdd"]');
  assert.equal(await ev(page, () => S.shopExtra.length), 2);                          // مش بيتكرر
  // الحاجة الجديدة: "اشتريته" بيفتح تسجيل مصروف بالاسم، وبعد التسجيل بتتشال
  await page.click('[data-sx] [data-act="sxBuy"]');
  assert.equal(await page.inputValue('#sheetBody [name="note"]'), 'شاحن موبايل');
  await fill(page, 'amount', 250); await submit(page);
  assert.deepEqual(await ev(page, () => [S.shopExtra.map(x => x.name), S.tx.at(-1).amount, S.tx.at(-1).note]), [['صابون أطباق'], 250, 'شاحن موبايل']);
  // الصنف من الاستوك: شاشة الشراء العادية، والكمية بتتضاف للموجود
  await page.click('[data-sx] [data-act="sxBuy"]');
  assert.match(await page.textContent('#sheetTitle'), /اشتريت صابون أطباق/);
  await fill(page, 'qty', 1); await fill(page, 'amount', 40); await submit(page);
  assert.deepEqual(await ev(page, () => [S.shopExtra.length, estStock(byId(S.items, 'sb'))]), [0, 1]);
});

await test('جرد الخزنة ما بيطلّعش عجز وهمي لما المحجوز يتغيّر (حجز بتاريخ قديم): الفرق بيتحسب على الخزنة كلها، والقديم الغلط بيتصلّح', async page => {
  let asked = 0; page.removeAllListeners('dialog'); page.on('dialog', d => { asked++; d.accept(); });
  await ev(page, () => {
    const D = s => Date.parse(s);
    S.dues = S.dues || []; S.dues.push({ id: 'u', name: 'سارة', amount: 1000, date: '2026-12-01', repeat: 0 });
    S.cashCounts.push({ id: 'k1', ts: D('2026-10-01T10:00:00'), date: '2026-10-01', amount: 1000, total: 1000 });
    // شال 500 للميعاد بتاريخ قبل الجرد (الفلوس لسه في الخزنة) — ومصروف 100 بعد الجرد
    S.tx.push({ id: 'r', ts: D('2026-10-05T10:00:00'), type: 'reserve', dueId: 'u', dueDate: '2026-12-01', amount: 500, date: '2026-09-30', note: '' },
      { id: 'e', ts: D('2026-10-03T10:00:00'), type: 'exp', cat: 'food', amount: 100, date: '2026-10-03' });
    save();
  });
  await ev(page, () => cashCount());
  assert.match(await page.textContent('#sheetBody'), /المفروض معاك\s*900/);     // 1000 − 100 (الحجز مش بيطلّع فلوس)
  await fill(page, 'amount', 900); await submit(page);
  assert.equal(await ev(page, () => S.tx.filter(t => t.cashDiff).length), 0);   // قبل كده كان بيطلع عجز 500 وهمي
  assert.equal(await ev(page, () => Math.round(cashBalance().value)), 400);   // رصيدك = 900 − 500 محجوز
  // فرق قديم اتسجل غلط بالطريقة القديمة بيتصلّح، والعجز الحقيقي بيتسجّل صح
  const r = await ev(page, () => {
    const c = S.cashCounts.at(-1);
    S.tx.push({ id: 'cd_' + c.id, ts: c.ts - 3, date: c.date, type: 'exp', cat: 'cashdiff', cashDiff: '-', amount: 500, note: 'فرق خزنة — عجز' });
    S.cashCounts.push({ id: 'k3', ts: c.ts + 1000, date: c.date, amount: 300, total: 800 });   // عدّ 800 بعد شوية: عجز حقيقي 100
    const n = cashDiffFix();
    return { n, cd: S.tx.filter(t => t.cashDiff).map(t => [t.id, t.cashDiff, t.amount]) };
  });
  assert.deepEqual(r.cd, [['cd_k3', '-', 100]]);
  await ev(page, () => cashAudit());
  assert.match(await page.textContent('#sheetBody'), /عجز 100/);
  assert.match(await page.textContent('#sheetBody'), /عدّيت تاني بعده في نفس اليوم/);
  assert.equal(asked, 0);
});

await test('🔎 ساعدني ألاقي الفرق: حركة بتاريخ قبل الجرد اللي قبله، التزام ما اتسجلش، أيام فاضية، حاجة يومية ناقصة', async page => {
  const r = await ev(page, () => {
    const D = s => Date.parse(s), dd = d => '2026-10-' + String(d).padStart(2, '0');
    S.bills.push({ id: 'g', name: 'غاز', amount: 126, dueDay: 5 });
    S.cashCounts.push({ id: 'k1', ts: D('2026-10-01T22:00:00'), date: '2026-10-01', amount: 2000, total: 2000 });
    // مواصلات كل يوم من 20 سبتمبر — وناقصة يوم 5
    for(let d = 20; d <= 30; d++) S.tx.push({ id: 'm9' + d, ts: D('2026-09-' + d + 'T09:00:00'), type: 'exp', cat: 'transport', amount: 20, date: '2026-09-' + d, note: 'مواصلات' });
    [2, 3, 4, 6].forEach(d => S.tx.push({ id: 'm' + d, ts: D(dd(d) + 'T09:00:00'), type: 'exp', cat: 'transport', amount: 20, date: dd(d), note: 'مواصلات' }));
    S.tx.push({ id: 'x5', ts: D(dd(5) + 'T13:00:00'), type: 'exp', cat: 'food', amount: 60, date: dd(5), note: 'غدا' });
    // اتسجلت يوم 3 بس بتاريخ 30 سبتمبر (قبل الجرد) — 450
    S.tx.push({ id: 'old', ts: D(dd(3) + 'T20:00:00'), type: 'exp', cat: 'house', amount: 450, date: '2026-09-30', note: 'سوق' });
    S.cashCounts.push({ id: 'k2', ts: D(dd(8) + 'T22:00:00'), date: dd(8), amount: 1000, total: 1000 });
    save(); EPOCH++;
    const H = diffHints(byId(S.cashCounts, 'k2'), 'w_main');
    return { D: H.D, titles: H.out.map(x => x[0].split(' ')[0]), txt: H.out.map(x => x[2]).join(' ').replace(/<[^>]+>/g, ' ') };
  });
  assert.equal(r.D, -860);   // المفروض 2000 − (4 مواصلات × 20 + غدا 60) = 1860، وعدّ 1000
  assert.deepEqual(r.titles, ['📅', '📋', '🗓️', '🔁']);
  assert.match(r.txt, /سوق/); assert.match(r.txt, /غاز/); assert.match(r.txt, /مواصلات/);
  await ev(page, () => cashAudit());
  await page.click('[data-act="diffHelp"][data-id="k2"]');
  assert.match(await page.textContent('#sheetBody'), /ناقص\s*860/);
});

await test('مراجعة رقم الجرد: 50 بدل 0.05، أو أكتر من اللي كان + اللي اتشرى، بينبّه ويعلّم الصف — وموافق يكمّل', async page => {
  await ev(page, () => {
    const D = s => Date.parse(s);
    S.items.push({ id: 'k', name: 'كمون', group: 'توابل', base: 'KG', price: 400 }, { id: 'r', name: 'رز', group: 'تموين', base: 'KG', price: 30 }, { id: 'z', name: 'زيت', group: 'تموين', base: 'L', price: 60 });
    S.counts.push({ id: 'c1', ts: D('2026-09-20T10:00:00'), itemId: 'k', date: '2026-09-20', qty: 0.08 }, { id: 'c2', ts: D('2026-10-01T10:00:00'), itemId: 'k', date: '2026-10-01', qty: 0.06 },
      { id: 'c3', ts: D('2026-10-01T10:00:00'), itemId: 'r', date: '2026-10-01', qty: 2 }, { id: 'c4', ts: D('2026-10-01T10:00:00'), itemId: 'z', date: '2026-10-01', qty: 1 });
    S.tx.push({ id: 'b', ts: D('2026-10-03T10:00:00'), type: 'exp', cat: 'house', itemId: 'r', qty: 1, amount: 30, date: '2026-10-03' });
    save(); ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'jard' });
  });
  const chk = await ev(page, () => [countCheck(byId(S.items, 'k'), 50), countCheck(byId(S.items, 'r'), 5), countCheck(byId(S.items, 'r'), 2.5), countCheck(byId(S.items, 'z'), 0.8)].map(x => x && (x.hint || x.why)));
  assert.match(chk[0], /يمكن قصدك 50 جم/);              // كمون 50 KG = المتوقع (~0.05) × 1000
  assert.match(chk[1], /أكتر من آخر جرد \+ اللي اشتريته بعده \(3 KG\)/);
  assert.deepEqual(chk.slice(2), [null, null]);           // رز 2.5 من 3، زيت 0.8 — طبيعي
  let msg = ''; page.removeAllListeners('dialog'); page.on('dialog', d => { msg = d.message(); d.dismiss(); });
  await page.fill('#jardForm input[data-item="k"]', '50'); await page.dispatchEvent('#jardForm input[data-item="k"]', 'input');
  await page.click('[data-act="saveJard"]');
  assert.match(msg, /كمون: 50 KG/);
  assert.equal(await ev(page, () => S.counts.length), 4);                                    // ما اتسجلش
  assert.equal(await page.$$eval('#jardForm .jard-row.chk', a => a.length), 1);
  await page.fill('#jardForm input[data-item="k"]', '0.05'); await page.dispatchEvent('#jardForm input[data-item="k"]', 'input');
  assert.equal(await page.$$eval('#jardForm .jard-row.chk', a => a.length), 0);
  page.removeAllListeners('dialog'); page.on('dialog', d => d.accept());
  await page.click('[data-act="saveJard"]'); if (await page.isVisible('#sheetWrap.open')) await submit(page);
  assert.equal(await ev(page, () => S.counts.filter(c => c.itemId === 'k').at(-1).qty), 0.05);
  // ولو موافق على رقم غريب: بيتسجّل زي ما هو
  await ev(page, () => countItem('r'));
  await page.selectOption('#sheetBody [name="ju"]', 'base').catch(() => {});
  await fill(page, 'qty', 30); await submit(page);
  assert.equal(await ev(page, () => S.counts.filter(c => c.itemId === 'r').at(-1).qty), 30);
});

await test('أشتري إيه: العبوة المقفولة ما بتتقربش لفوق لو الزيادة صغيرة (115 جرام والعلبة 110 = علبة واحدة)', async page => {
  const r = await ev(page, () => {
    S.settings.bufferDays = 0; S.settings.coverMode = 'month';
    const mk = (id, monthly, have) => { S.items.push({ id, name: 'صنف ' + id, group: 'تموين', base: 'KG', pu: 'علبة', pf: 0.11, monthly, price: 100, loose: false });
      S.counts.push({ id: 'c' + id, ts: Date.now() - 5, itemId: id, date: '2026-10-09', qty: have }); };
    mk('a', 0.115, 0);      // 115 جرام وعندك صفر → علبة (1.05 علبة)
    mk('b', 0.15, 0);       // 150 جرام → 1.36 علبة → علبتين
    mk('c', 0.115, 0.1);    // عندك 100 جرام ومحتاج 115 → ناقص 15 جرام (0.14 علبة) → ولا حاجة
    mk('d', 0.015, 0);      // خلصان ومحتاج 15 جرام بس → علبة (مفيش عندك خالص)
    save(); EPOCH++;
    return ['a', 'b', 'c', 'd'].map(id => +(shopList().find(x => x.it.id === id).qty / 0.11).toFixed(2));
  });
  assert.deepEqual(r, [1, 2, 0, 1]);
});

await test('شراء ببلاش (لبن جالك ببلاش): تعدّل الكمية من غير ما يطلب مبلغ، والسعر ما يتغيّرش', async page => {
  await ev(page, () => {
    S.items.push({ id: 'l', name: 'لبن', group: 'ألبان', base: 'L', pu: 'علبة', pf: 1, price: 50 });
    S.tx.push({ id: 'f', ts: Date.now() - 1000, type: 'exp', cat: 'house', itemId: 'l', qty: 2, amount: 0, date: '2026-10-08', note: 'لبن', u: { n: 'علبة', f: 1 } });
    save(); quickAdd({ tx: byId(S.tx, 'f') });
  });
  await fill(page, 'qty', 1); await submit(page);
  assert.deepEqual(await ev(page, () => { const x = byId(S.tx, 'f'); return [x.qty, x.amount, byId(S.items, 'l').price]; }), [1, 0, 50]);
});

await test('أشتري إيه: فلتر بالقسم (وعليه فاضل كام في السلة)، وبيفضل محفوظ', async page => {
  await ev(page, () => {
    S.items.push({ id: 'a', name: 'طماطم', group: 'خضار', base: 'KG', monthly: 3, price: 20 }, { id: 'b', name: 'خيار', group: 'خضار', base: 'KG', monthly: 3, price: 20 },
      { id: 'c', name: 'صابون', group: 'منظفات', base: 'PCS', monthly: 3, price: 20 });
    ['a', 'b', 'c'].forEach(id => S.counts.push({ id: 'k' + id, ts: Date.now() - 9, itemId: id, date: '2026-10-09', qty: 0 }));
    save(); ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'shop' });
  });
  const rows = () => page.$$eval('tr[data-act="buyItem"]', a => a.map(r => r.dataset.id).sort());
  assert.deepEqual(await rows(), ['a', 'b', 'c']);
  await page.click('[data-act="shopGroup"][data-v="خضار"]');
  assert.deepEqual(await rows(), ['a', 'b']);
  await page.click('tr[data-id="a"] [data-act="shopTick"]');
  assert.match(await page.textContent('[data-act="shopGroup"][data-v="خضار"]'), /1\/2/);
  await page.reload(); await ev(page, () => { ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'shop' }); });
  assert.deepEqual(await rows(), ['a', 'b']);
  await page.click('[data-act="shopGroup"][data-v=""]');
  assert.deepEqual(await rows(), ['a', 'b', 'c']);
});

await test('لصق فاتورة: السطر اللي مالوش صنف وفيه وحدة بيتعمله صنف جديد (المقياس من الوحدة والمجموعة من الاسم)، و"توصيل 1 35" مصروف', async page => {
  await ev(page, () => { S.items.push({ id: 's', name: 'سكر', group: 'تموين', base: 'KG', pu: 'كيس', pf: 1, price: 30 }); save();
    importReview('buy', parseListText('سكر 1 كيلو 30\nسلاكات 30 قطعة 15\nفراولة طازة 400 جرام 18\nرسوم توصيل 1 35')); });
  const sel = await page.$$eval('#sheetBody select[data-imp]', a => a.map(s => s.value));
  assert.deepEqual(sel, ['s', '__new', '__new', '__exp']);
  await submit(page);
  const r = await ev(page, () => S.items.filter(i => i.id !== 's').map(i => [i.name, i.base, i.group, itemBuys(i)[0].qty, +i.price.toFixed(3)]));
  assert.deepEqual(r, [['سلاكات', 'PCS', 'عناية شخصية', 30, 0.5], ['فراولة طازة', 'KG', 'خضار وفاكهة', 0.4, 45]]);
  assert.equal(await ev(page, () => +S.tx.filter(t => t.grp).reduce((a, t) => a + t.amount, 0).toFixed(2)), 98);
  assert.match(await page.textContent('#toast'), /2 صنف جديد/);
});

await test('تعديل مصروف قبل جرد الفلوس: الرصيد زي ما عدّيته وفرق الخزنة بيتحسب على طول — وفرق الخزنة نفسه مش بيتعدّل بإيدك', async page => {
  await ev(page, () => {
    const D = s => Date.parse(s);
    S.cashCounts.push({ id: 'k1', ts: D('2026-10-01T10:00:00'), date: '2026-10-01', amount: 1000, total: 1000 }, { id: 'k2', ts: D('2026-10-05T10:00:00'), date: '2026-10-05', amount: 600, total: 600 });
    S.tx.push({ id: 'e', ts: D('2026-10-03T10:00:00'), type: 'exp', cat: 'food', amount: 62, date: '2026-10-03' });
    cashDiffFix(); save();   // زي ما البرنامج بيعمل وقت الجرد / لما يفتح
  });
  const st = () => ev(page, () => [Math.round(cashBalance().value), S.tx.filter(t => t.cashDiff).map(t => [t.cashDiff, t.amount])]);
  assert.deepEqual(await st(), [600, [['-', 338]]]);      // 1000 − 62 = 938، عدّ 600 → عجز 338
  await ev(page, () => quickAdd({ tx: byId(S.tx, 'e') }));
  assert.match(await page.textContent('#sheetBody'), /مش هيغيّر رصيدك/);
  await fill(page, 'amount', 82); await submit(page);
  assert.deepEqual(await st(), [600, [['-', 318]]]);      // المصروف زاد 20 → العجز قل 20، والرصيد زي ما هو
  await ev(page, () => quickAdd({ tx: S.tx.find(t => t.cashDiff) }));
  assert.equal(await page.getAttribute('#sheetBody [name="amount"]', 'readonly'), '');
  assert.match(await page.textContent('#sheetBody'), /فرق محسوب لوحده/);
});

await test('هدف لسه ما بدأش: مش بيتخصم من خطة الشهر لحد شهر البداية', async page => {
  await ev(page, () => { ACT.tab({ tab: 'goals' }); goalForm(); });
  await fill(page, 'name', 'عربية'); await fill(page, 'target', 120000);
  const mp = async (n, y, m) => { await page.selectOption(`#sheetBody [data-mp="${n}"][data-mpk="y"]`, y); await page.selectOption(`#sheetBody [data-mp="${n}"][data-mpk="m"]`, m); };
  await mp('deadline', '2027', '12'); await mp('start', '2027', '01');
  assert.equal(await page.inputValue('#sheetBody [name="start"]'), '2027-01');
  await submit(page);
  const r = await ev(page, () => {
    const g = S.goals[0], pr = goalProjection(g);
    return { start: g.start, planned: Math.round(summary(VIEW).savePlanned), base: Math.round(pr.base), atDl: Math.round(pr.atDeadline),
      reach: pr.reachAt, note: !!document.querySelector('[data-act="goalStartNow"]') };
  });
  // من يناير لديسمبر 2027 = 12 شهر → 10,000 في الشهر، والشهر ده صفر
  assert.deepEqual(r, { start: '2027-01', planned: 0, base: 10000, atDl: 120000, reach: 14, note: true });
  await page.click('[data-act="goalStartNow"]');
  assert.equal(await ev(page, () => Math.round(summary(VIEW).savePlanned)), Math.round(120000 / 15));
});

await test('خطة الشهر: الاستوك = اللي اتصرف + اللي فاضل تشتريه لآخر الشهر', async page => {
  const r = await ev(page, () => {
    S.items.push({ id: 'z', name: 'رز', group: 'تموين', base: 'KG', monthly: 30, price: 10 });   // كيلو في اليوم
    S.counts.push({ id: 'k', ts: 1, itemId: 'z', date: '2026-10-09', qty: 5 });
    S.tx.push({ id: 'b', ts: 2, type: 'exp', cat: 'house', itemId: 'z', qty: 2, amount: 50, date: '2026-10-09' });
    S.settings.coverMode = 'period'; S.settings.bufferDays = 3;
    save(); const o = summary(VIEW);
    return [o.houseSpent, Math.round(o.houseToBuy), Math.round(o.houseReserved), Math.round(o.houseMonthly), Math.round(sum(shopList(), x => x.cost))];
  });
  // من بكرة (10) لـ 31 أكتوبر = 22 يوم (النهاردة مش في الحسبة) + 3 احتياطي = 25 كيلو، عندك 7 → تشتري 18 × 10 = 180 — نفس قايمة الشراء بالظبط
  assert.deepEqual(r, [50, 180, 230, 300, 180]);
  // "أشتري إيه" على شهر كامل: القايمة 30 يوم، بس خطة الشهر بتحسب لآخر الشهر بس
  const r2 = await ev(page, () => { S.settings.coverMode = 'month'; save(); EPOCH++; return [Math.round(summary(VIEW).houseToBuy), Math.round(sum(shopList(), x => x.cost))]; });
  assert.deepEqual(r2, [180, 260]);
  await ev(page, () => { ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'shop' }); });
  assert.match(await page.textContent('body'), /لآخر الشهر المالي \(22 يوم\) هتحتاج بـ 180/);
});

await test('خطة الشهر: المواعيد بتتخصم بس لما تشيل فعلًا', async page => {
  const r = await ev(page, () => {
    S.incomes.push({ id: 'i', name: 'المرتب', amount: 10000, day: 1 });
    S.dues.push({ id: 'u', name: 'المدرسة', amount: 3000, baseAmount: 3000, date: '2026-12-15', repeat: 0 }); save();
    const a = summary(VIEW);
    S.tx.push({ id: 'r', ts: 1, type: 'reserve', dueId: 'u', dueDate: '2026-12-15', amount: 400, date: '2026-10-09' }); save();
    const b = summary(VIEW), next = summary(addMonths(VIEW, 1));
    return [Math.round(a.reservePlanned), Math.round(a.reserveToDo), Math.round(b.reservePlanned), Math.round(b.reserveToDo), Math.round(next.reservePlanned)];
  });
  // 3000 على 3 شهور = 1000 الشهر ده؛ الشهر الجاي (تخطيط) بيتحسب بالمطلوب: (3000−400)÷2
  assert.deepEqual(r, [0, 1000, 400, 600, 1300]);
});

await test('فاضل للمصروف من الخزنة: المحجوز + اللي لسه عليك + الفاضل = الخزنة', async page => {
  const r = await ev(page, () => {
    S.incomes.push({ id: 'i', name: 'المرتب', amount: 10000, day: 1 });
    S.bills.push({ id: 'bl', name: 'نت', amount: 1000, dueDay: 20 });
    S.dues.push({ id: 'u', name: 'المدرسة', amount: 3000, baseAmount: 3000, date: '2026-12-15', repeat: 0 });
    S.tx.push({ id: 'in', ts: 1, type: 'inc', incomeId: 'i', amount: 10000, date: '2026-10-01' });
    S.cashCounts.push({ id: 'c', ts: 2, date: '2026-10-02', amount: 8000 });        // معاه أقل: 2000 اتصرفوا من غير تسجيل
    S.tx.push({ id: 'rs', ts: 3, type: 'reserve', dueId: 'u', dueDate: '2026-12-15', amount: 3000, date: '2026-10-05' });
    S.tx.push({ id: 'e', ts: 4, type: 'exp', cat: 'food', amount: 500, date: '2026-10-06' });
    save(); const o = summary(VIEW);
    S.incomes.push({ id: 'i2', name: 'دخل تاني', amount: 5000, day: 25 }); save();   // دخل لسه ما نزلش
    const o2 = summary(VIEW);
    return { safe: o.safe, res: o.reservedAll, owed: o.owedLeft, free: o.free, gap: Math.round(o.cashGap), sum: o.reservedAll + o.owedLeft + o.free,
      free2: o2.free, pending: o2.incPending };
  });
  // رصيد = 8000 − 3000 − 500 = 4500 · الخزنة 7500 · لسه عليك النت 1000 · فاضل 3500 — والدخل اللي لسه ما نزلش مش بيزوّده
  assert.deepEqual(r, { safe: 7500, res: 3000, owed: 1000, free: 3500, gap: -2000, sum: 7500, free2: 3500, pending: 5000 });
});

await test('مراجعة الاستوك: صفر+صفر، تغيير العبوة، المبلغ المقترح، تعديل الشراء', async page => {
  const r = await ev(page, () => {
    // صفر وبعده صفر: يرجع للتقديري ويفضل في قايمة الشراء
    S.items.push({ id: 'z', name: 'سكر', group: 'تموين', base: 'PCS', monthly: 30, price: 2 });
    S.counts.push({ id: 'a', ts: 1, itemId: 'z', date: '2026-09-20', qty: 0 }, { id: 'b', ts: 2, itemId: 'z', date: '2026-10-09', qty: 0 });
    S.items.push({ id: 'm', name: 'مكرونة', group: 'تموين', base: 'KG', pu: 'كيس', pf: 0.45, monthly: 4.5, price: 100 / 3 });
    save();
    return { rate: dailyRate(byId(S.items, 'z')).v, buy: shopList().find(x => x.it.id === 'z').qty };
  });
  assert.deepEqual(r, { rate: 1, buy: 33 });
  // تغيير العبوة من كيس 0.45 لكرتونة 4.5 من غير لمس الأرقام: القيمة بالكيلو ما تتغيرش
  await ev(page, () => { itemForm('m'); document.querySelectorAll('#sheetBody details').forEach(d => d.open = true); });   // التعديل جوه "بيانات الصنف" المقفولة
  await page.selectOption('#sheetBody [name="pu"]', 'كرتونة'); await fill(page, 'pf', '4.5');
  await page.dispatchEvent('#sheetBody [name="pf"]', 'change');
  await submit(page);
  assert.deepEqual(await ev(page, () => { const it = byId(S.items, 'm'); return [it.pf, +it.monthly.toFixed(3), +it.price.toFixed(2)]; }), [4.5, 4.5, 33.33]);
  // فتح الصنف وحفظه من غير تغيير ما يزحزحش الأرقام
  await ev(page, () => { byId(S.items, 'z').monthly = 1; byId(S.items, 'z').pu = 'طبق'; byId(S.items, 'z').pf = 30; save(); itemForm('z'); document.querySelectorAll('#sheetBody details').forEach(d => d.open = true); });
  await submit(page);
  assert.equal(await ev(page, () => byId(S.items, 'z').monthly), 1);
  // الشراء بالمبلغ المقترح زي ما هو ما يغيرش السعر، والكمية بتحدّث المبلغ
  await ev(page, () => { byId(S.items, 'm').pu = 'كيس'; byId(S.items, 'm').pf = 0.5; byId(S.items, 'm').price = 30; save(); buyItem('m'); });
  await fill(page, 'qty', 3);
  assert.equal(await page.inputValue('#sheetBody [name="amount"]'), '45');
  await submit(page);
  assert.deepEqual(await ev(page, () => [S.tx.at(-1).qty, S.tx.at(-1).amount, byId(S.items, 'm').price]), [1.5, 45, 30]);
  // تعديل الشراء: الكمية بالكيس، والسعر يتظبط لو دي آخر مرة
  await ev(page, () => quickAdd({ tx: S.tx.at(-1) }));
  assert.equal(await page.inputValue('#sheetBody [name="qty"]'), '3');
  await fill(page, 'qty', 2); await fill(page, 'amount', 40); await submit(page);
  assert.deepEqual(await ev(page, () => [S.tx.at(-1).qty, byId(S.items, 'm').price]), [1, 40]);
});

await test('مراجعة الحسابات: السحب من الهدف، الشهور الجاية، سقف التحويش، الديون المسددة، التواريخ', async page => {
  const r = await ev(page, () => {
    const out = {};
    // سحب من هدف: المطلوب ما يزيدش والفلوس تفضل في "فاضل"
    S.cashCounts.push({ id: 'c', ts: 1, date: '2026-10-08', amount: 10000 });
    S.goals.push({ id: 'g', name: 'عربية', target: 100000, initial: 40000, deadline: '2027-09' });
    S.tx.push({ id: 'w', ts: 2, type: 'save', goalId: 'g', amount: -3000, date: '2026-10-09' });
    save(); let o = summary(VIEW); out.withdraw = [Math.round(o.owedLeft), Math.round(o.free)];
    S.goals = []; S.tx = []; S.cashCounts = [];
    // الشهور الجاية: هدف بيبدأ يناير، ميعاد 3000 في ديسمبر شايل له 400، ميعاد شهري 600، دين 3000 بقسط 1000
    S.goals.push({ id: 'g2', name: 'عربية', target: 120000, deadline: '2027-12', start: '2027-01' });
    S.dues.push({ id: 'u', name: 'مدرسة', amount: 3000, baseAmount: 3000, date: '2026-12-15', repeat: 0 });
    S.dues.push({ id: 'm', name: 'نادي', amount: 600, baseAmount: 600, date: '2026-10-20', repeat: 1, dom: 20 });
    S.tx.push({ id: 'rs', ts: 3, type: 'reserve', dueId: 'u', dueDate: '2026-12-15', amount: 400, date: '2026-10-09' });
    S.debts.push({ id: 'd', name: 'سلفة', total: 3000, monthly: 1000, dueDay: 5 });
    save();
    const at = k => summary(addMonths(VIEW, k));
    out.goalJan = Math.round(at(3).savePlanned);
    out.duesNovDec = [1, 2].map(k => Math.round(sum(at(k).dueLines.filter(l => l.d.id === 'u'), l => l.planned)));
    out.monthly = [1, 2].map(k => Math.round(sum(at(k).dueLines.filter(l => l.d.id === 'm'), l => l.planned)));
    out.debt = [0, 1, 2, 3, 4].map(k => Math.round(at(k).debtPlanned));
    // دين اتسدد كله من غير الميعاد: الميعاد بتاعه يختفي
    S.dues.push({ id: 'dd', name: '', debtId: 'd', amount: 3000, baseAmount: 3000, date: '2026-12-01', repeat: 0 });
    S.tx.push({ id: 'pd', ts: 4, type: 'debt', debtId: 'd', amount: 3000, date: '2026-10-09' }); save();
    out.paidDue = activeDues().some(d => d.id === 'dd');
    // سقف التحويش: فاضل 500 بس
    S.goals = [{ id: 'g3', name: 'موبايل', target: 3000, initial: 2500, monthly: 2000, deadline: '2027-06' }]; save();
    out.cap = [Math.round(goalPlanMonthly(S.goals[0])), Math.round(-sum(forecast(90).pts.flatMap(p => p.ev).filter(e => e.goal), e => e.a))];
    // التواريخ: يوم 31 ما يزحفش، ولما الشهر بيبدأ 25 فاتورة يوم 31 تيجي آخر سبتمبر
    out.dom = [addMonthsDate('2027-01-31', 1, 31), addMonthsDate('2027-02-28', 1, 31)];
    S.settings.cycleDay = 25; out.d31 = dueDateIn(periodRange({ y: 2026, m: 8 }), 31); S.settings.cycleDay = 1;
    return out;
  });
  assert.deepEqual(r, { withdraw: [5000, 8000], goalJan: 10000, duesNovDec: [1300, 1300], monthly: [600, 600], debt: [1000, 1000, 1000, 0, 0],
    paidDue: false, cap: [500, 500], dom: ['2027-02-28', '2027-03-31'], d31: '2026-09-30' });
});

await test('مراجعة التسجيل: مسح دفعة ميعاد، تعديل ميعاد مدفوع جزء منه، المحفظة في التعديل، عنوان اليوم', async page => {
  await ev(page, () => { S.cashCounts.push({ id: 'c', ts: 1, date: '2026-10-08', amount: 10000 });
    S.dues.push({ id: 'u', name: 'تأمين', amount: 3000, baseAmount: 3000, date: '2026-12-15', repeat: 0 });
    S.tx.push({ id: 'r', ts: 2, type: 'reserve', dueId: 'u', dueDate: '2026-12-15', amount: 1000, date: '2026-10-09' }); save(); payDue('u'); });
  await submit(page);
  assert.deepEqual(await ev(page, () => [cashBalance().value, !!byId(S.dues, 'u').paidOn]), [7000, true]);
  // مسح الدفعة من اليومية: الميعاد يرجع والمحجوز يرجع محجوز
  await ev(page, () => ACT.delTx({ id: S.tx.find(t => t.type === 'bill').id }));
  assert.deepEqual(await ev(page, () => [cashBalance().value, !!byId(S.dues, 'u').paidOn, totalReserved(), S.tx.length]), [9000, false, 1000, 1]);
  // دفع جزء وبعدين فتح الميعاد وحفظه زي ما هو: الباقي يفضل 2500
  await ev(page, () => payDue('u')); await fill(page, 'amount', 500); await submit(page);
  await ev(page, () => dueForm('u')); await submit(page);
  assert.equal(await ev(page, () => byId(S.dues, 'u').amount), 2500);
  // تعديل حركة قديمة من غير محفظة: تفضل في محفظتها
  const w = await ev(page, () => { S.wallets.push({ id: 'w2', name: 'بنك', icon: '🏦' }); S.settings.lastWallet = 'w2';
    S.tx.push({ id: 'old', ts: 5, type: 'exp', cat: 'food', amount: 50, date: '2026-10-09' }); save(); quickAdd({ tx: byId(S.tx, 'old') }); return 0; });
  await fill(page, 'note', 'ملاحظة'); await submit(page);
  assert.equal(await ev(page, () => walletOf(byId(S.tx, 'old'))), 'w_main');
  // عنوان اليوم ما يكتبش "−-200" لما فيه سحب من هدف
  const head = await ev(page, () => { S.tx = [{ id: 'wd', ts: 6, type: 'save', goalId: 'x', amount: -200, date: '2026-10-07' }]; save(); ACT.tab({ tab: 'log' }); return document.querySelector('.day-h').textContent; });
  assert.ok(!head.includes('−-'), head);
});

await test('جرد صنف لوحده: الاستهلاك بيتحسب بالساعة من آخر جرد، ورسالة بالنتيجة', async page => {
  await ev(page, () => {
    S.items.push({ id: 's', name: 'سكر', group: 'تموين', base: 'KG', pu: 'كيس', pf: 1, monthly: 2, price: 30 });
    S.counts.push({ id: 'p', ts: new Date('2026-10-03T04:00:00').getTime(), itemId: 's', date: '2026-10-03', qty: 1.8 }); save(); countItem('s');
  });
  await fill(page, 'qty', '1.5'); await submit(page);
  const msg = (await page.textContent('#toast')).replace(/[\u2066\u2069]/g, '');
  assert.match(msg, /6 يوم و6 ساعة/); assert.match(msg, /استهلكت 1.5 كيس|استهلكت 0.3/);
  assert.match(msg, /1.44/);
  // معدل متعلَّم بالساعة، والمتوقع بيقل بالساعة
  const r = await ev(page, () => {
    S.counts.push({ id: 'a', ts: new Date('2026-10-01T10:00:00').getTime(), itemId: 'z', date: '2026-10-01', qty: 2 },
      { id: 'b', ts: new Date('2026-10-09T08:00:00').getTime(), itemId: 'z', date: '2026-10-09', qty: 1.2 });
    S.items.push({ id: 'z', name: 'رز', group: 'تموين', base: 'KG', monthly: 0 }); save();   // من غير تقدير: المعدل = الجرد بس
    const it = byId(S.items, 'z');
    return [+(learnedDaily(it)).toFixed(4), +estStock(it).toFixed(4)];
  });
  // 0.8 كيلو في 7 يوم و22 ساعة = 0.10105/يوم · من 8 الصبح لـ 10 = ساعتين
  assert.deepEqual(r, [+(0.8 / (7 + 22 / 24)).toFixed(4), +(1.2 - 0.8 / (7 + 22 / 24) * 2 / 24).toFixed(4)]);
});

await test('جرد صنف واحد بس بيحدّث قايمة الشراء على طول (من الجرد ومن جرد الصنف)', async page => {
  const buy = n => ev(page, n => { const x = shopList().find(y => y.it.name === n); return [+x.have.toFixed(2), x.qty]; }, n);
  await ev(page, () => { ACT.seedItems(); S.items.forEach(it => { it.monthly = 3; it.price = 20; }); const t = new Date('2026-10-02T10:00:00').getTime();
    S.items.forEach((it, i) => S.counts.push({ id: 'k' + i, ts: t + i, itemId: it.id, date: '2026-10-02', qty: it.monthly * 2 })); save();
    ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'jard' }); });
  const before = await buy('سكر'), other = await buy('رز');
  assert.equal(before[1], 0, 'قبل الجرد: عنده كفاية');
  const id = await ev(page, () => S.items.find(i => i.name === 'سكر').id);
  await page.fill(`#jardForm input[data-item="${id}"]`, '0.5'); await page.click('[data-act="saveJard"]');
  if (await page.isVisible('#sheetWrap.open')) await submit(page);
  const after = await buy('سكر');
  assert.ok(after[0] < 0.6 && after[1] > 0, 'السكر لازم يدخل القايمة: ' + after);
  assert.deepEqual(await buy('رز'), other, 'الأصناف التانية ما تتغيرش');
  // ومن "جرد الصنف ده"
  await ev(page, () => countItem(S.items.find(i => i.name === 'رز').id)); await fill(page, 'qty', '0'); await submit(page);
  assert.ok((await buy('رز'))[1] > 0);
  await ev(page, () => ACT.sub({ k: 'stock', v: 'shop' }));
  assert.ok(await page.isVisible('text=سكر') && await page.isVisible('text=رز'));
});

await test('من غير جرد: "خلص" ← شراء ← "خلص" بيحسب الاستهلاك الحقيقي', async page => {
  const r = await ev(page, () => {
    S.items.push({ id: 'f', name: 'فول', group: 'تموين', base: 'KG', pu: 'كيس', pf: 0.5, monthly: 1, price: 40 });
    const at = s => new Date(s).getTime();
    S.counts.push({ id: 'o1', ts: at('2026-09-20T20:00:00'), itemId: 'f', date: '2026-09-20', qty: 0 });            // خلص
    S.tx.push({ id: 'b1', ts: at('2026-09-21T12:00:00'), type: 'exp', cat: 'house', itemId: 'f', qty: 1.5, amount: 120, date: '2026-09-21' });   // اشترى 3 أكياس
    S.counts.push({ id: 'o2', ts: at('2026-10-09T08:00:00'), itemId: 'f', date: '2026-10-09', qty: 0 });            // خلص تاني
    save(); const it = byId(S.items, 'f');
    return { perMonth: +(learnedDaily(it) * 30).toFixed(2), src: dailyRate(it).src };
  });
  // 1.5 كيلو في 18.5 يوم → 2.43 كيلو في الشهر، محسوب من غير ولا جرد
  assert.deepEqual(r, { perMonth: +(1.5 / 18.5 * 30).toFixed(2), src: 'learned' });
});

await test('إيقاف صنف: "مش الشهر ده" و"موسمي" بيطلعوه من القايمة والخطة، و"رجّعه" بيرجّعه', async page => {
  await ev(page, () => { S.items.push({ id: 'mg', name: 'مانجا', group: 'فاكهة', base: 'KG', monthly: 3, price: 60 }, { id: 'tm', name: 'طماطم', group: 'خضار', base: 'KG', monthly: 6, price: 20 }); save();
    ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'shop' }); });
  const inList = () => ev(page, () => shopList().filter(x => x.qty > 0).map(x => x.it.id).sort());
  const toBuy = () => ev(page, () => Math.round(summary(VIEW).houseToBuy));
  assert.deepEqual(await inList(), ['mg', 'tm']);
  const all = await toBuy();
  await page.click('tr[data-id="mg"] [data-act="itemPause"]'); await page.click('#sheetBody [data-v="always"]');
  assert.deepEqual(await inList(), ['tm']);
  assert.ok(await toBuy() < all, 'المانجا لازم تطلع من الخطة');
  assert.ok(await page.isVisible('text=موسمي — لحد ما ترجّعه'));
  await page.click('tr[data-id="tm"] [data-act="itemPause"]'); await page.click('#sheetBody [data-v="month"]');
  assert.deepEqual([await inList(), await ev(page, () => byId(S.items, 'tm').pause)], [[], '2026-10-31']);
  await page.click('[data-act="itemResume"][data-id="mg"]');
  assert.deepEqual(await inList(), ['mg']);
});

await test('البيت بيتكلف كام في الشهر: التزامات + استوك بالمجموعات + التصنيفات المختارة بس', async page => {
  const r = await ev(page, () => {
    S.bills.push({ id: 'el', name: 'كهربا', amount: 600, dueDay: 5 }, { id: 'ph', name: 'باقة موبايل', amount: 200, dueDay: 5 });
    S.items.push({ id: 'a', name: 'رز', group: 'تموين', base: 'KG', monthly: 10, price: 30 }, { id: 'b', name: 'صابون', group: 'منظفات', base: 'L', monthly: 2, price: 50 },
      { id: 'c', name: 'مانجا', group: 'فاكهة', base: 'KG', monthly: 3, price: 60, pause: 'always' });
    S.tx.push({ id: 'm', ts: 1, type: 'exp', cat: 'market', amount: 900, date: '2026-10-05' }, { id: 't', ts: 2, type: 'exp', cat: 'transport', amount: 500, date: '2026-10-05' });
    S.settings.homeBillsOff = ['ph']; save();
    const H = homeCost();
    return { total: Math.round(H.total), names: H.lines.map(l => l.name) };
  });
  // كهربا 600 + تموين 300 + منظفات 100 + خضار: 900 في 9 أيام → 3100 متوقع للشهر · من غير الموبايل والمواصلات والمانجا الموسمية
  assert.deepEqual(r, { total: 4100, names: ['سوبر ماركت وخضار', 'كهربا', 'استوك: تموين', 'استوك: منظفات'] });
  await ev(page, () => ACT.tab({ tab: 'report' }));
  assert.ok(await page.isVisible('text=البيت بيتكلف كام في الشهر'));
});

await test('حذف تصنيف: تختار المصروفات تتنقل لأنهي تصنيف، وتقدر تتراجع', async page => {
  await ev(page, () => { S.cats.push({ id: 'cafe', name: 'كافيه', icon: '☕' }); S.tx.push({ id: 'x', ts: 1, type: 'exp', cat: 'cafe', amount: 40, date: '2026-10-09' }); save(); ACT.delCat({ id: 'cafe' }); });
  await page.selectOption('#sheetBody [name="to"]', 'food'); await submit(page);
  assert.deepEqual(await ev(page, () => [S.cats.some(c => c.id === 'cafe'), byId(S.tx, 'x').cat]), [false, 'food']);
  await page.click('#undoBar [data-act="undo"]');
  assert.deepEqual(await ev(page, () => [S.cats.some(c => c.id === 'cafe'), byId(S.tx, 'x').cat]), [true, 'cafe']);
});

await test('خطة الشهر: سطور الخطة بتتجمع بالظبط لـ"متاح" و"فاضل" = حر للصرف', async page => {
  const r = await ev(page, () => {
    S.incomes.push({ id: 'i', name: 'مرتب', amount: 20000, day: 1 }, { id: 'i2', name: 'تاني', amount: 3000, day: 25 });
    S.bills.push({ id: 'b', name: 'كهربا', amount: 800, dueDay: 5 });
    S.dues.push({ id: 'u', name: 'عيد ميلاد', kind: 'event', amount: 1000, baseAmount: 1000, date: '2026-12-01', repeat: 12 });
    S.tx.push({ id: 'in', ts: 1, type: 'inc', incomeId: 'i', amount: 20000, date: '2026-10-01' }, { id: 'bp', ts: 2, type: 'bill', billId: 'b', amount: 800, date: '2026-10-05' },
      { id: 'l', ts: 3, type: 'lend', amount: 500, date: '2026-10-06' }, { id: 'ev', ts: 4, type: 'exp', cat: 'gifts', dueId: 'u', amount: 300, date: '2026-10-06' },
      { id: 'e', ts: 5, type: 'exp', cat: 'food', amount: 700, date: '2026-10-07' });
    S.cashCounts.push({ id: 'c', ts: 10, date: '2026-10-08', amount: 15000 });
    S.tx.push({ id: 'e2', ts: 11, type: 'exp', cat: 'food', amount: 200, date: '2026-10-09' });
    save(); const o = summary(VIEW);
    ACT.tab({ tab: 'home' });
    const lines = [...document.querySelectorAll('.plan-line')].map(el => [el.querySelector('span').textContent.trim().split('\n')[0], el.querySelector('b.num') ? el.querySelector('b.num').textContent : '']);
    const val = s => +s.replace(/[^\d.-]/g, '').replace(/^-?/, m => m) * (s.trim().startsWith('−') ? -1 : 1);
    const nums = lines.map(([k, v]) => [k, val(v)]);
    const idx = nums.findIndex(([k]) => k.includes('متاح للمصروف'));
    const top = nums.slice(0, idx).reduce((a, [, v]) => a + v, 0);
    return { top: Math.round(top), avail: Math.round(o.varAvail), card: Math.round(nums[idx][1]), free: Math.round(o.free), heroFree: document.querySelector('#heroMain').textContent.includes(fmt(o.free)) };
  });
  assert.equal(r.top, r.avail, 'مجموع السطور لازم = المتاح');
  assert.equal(r.card, r.avail); assert.ok(r.heroFree, 'حر للصرف فوق لازم = فاضل للمصروف');
  // معاه 15000 − 200 = 14800، مفيش حاجة لسه عليه → فاضل 14800
  assert.equal(r.free, 14800);
  // صرف النهاردة 200 → الفاضل يتقسم من بكرة: 14800 ÷ 22 يوم (10 لـ 31 أكتوبر)
  const txt = await page.textContent('.plan-line.total + .muted');
  assert.match(txt.replace(/[\u2066\u2069]/g, ''), /14,800 ÷ 22 يوم \(من بكرة لآخر الشهر\) = حوالي 673/);
});

await test('مناسبة: تصرف عليها على كذا مرة ("لسه هكمل")، وبعدين "خلصت" والباقي يرجع للرصيد', async page => {
  await ev(page, () => { S.cashCounts.push({ id: 'c', ts: 1, date: '2026-10-08', amount: 10000 });
    S.dues.push({ id: 'b', name: 'عيد ميلاد سارة', kind: 'event', cat: 'gifts', amount: 2000, baseAmount: 2000, date: '2026-10-31', repeat: 12, dom: 31 });
    S.tx.push({ id: 'r', ts: 2, type: 'reserve', dueId: 'b', dueDate: '2026-10-31', amount: 2000, date: '2026-10-09' }); save(); payDue('b'); });
  await fill(page, 'amount', 800); await page.selectOption('#sheetBody [name="cat"]', 'food'); await fill(page, 'note', 'تورتة'); await submit(page);   // الافتراضي: لسه هكمل
  assert.deepEqual(await ev(page, () => [S.tx.at(-2).cat, S.tx.at(-2).note]), ['food', 'عيد ميلاد سارة — تورتة']);
  const s1 = await ev(page, () => { const d = byId(S.dues, 'b'); return [d.amount, d.date, totalReserved(), cashBalance().value]; });
  assert.deepEqual(s1, [1200, '2026-10-31', 1200, 8000]);
  await ev(page, () => payDue('b'));
  assert.match(await page.textContent('#sheetBody .note'), /اتصرف عليها قبل كده 800/);
  await fill(page, 'amount', 900); await page.click('#sheetBody input[name="evdone"][value="1"] + .evopt'); await submit(page);
  const s2 = await ev(page, () => { const d = byId(S.dues, 'b'); return [d.amount, d.date, totalReserved(), cashBalance().value]; });
  // اتصرف 1700 من 2000 → الـ300 الباقيين رجعوا للرصيد، والمناسبة الجاية السنة الجاية بنفس الميزانية
  assert.deepEqual(s2, [2000, '2027-10-31', 0, 8300]);
});

await test('مناسبة: تعديلها بعد ما صرفت عليها ما يرجّعش الميزانية كاملة، والمحجوز الزيادة يرجع، وتربط مصروف قديم بيها', async page => {
  const st = () => ev(page, () => { const d = byId(S.dues, 'b'); return [d.amount, Math.round(dueReserved(d)), Math.round(cashBalance().value)]; });
  await ev(page, () => { S.cashCounts.push({ id: 'c', ts: 1, date: '2026-10-08', amount: 10000 });
    S.dues.push({ id: 'b', name: 'عيد ميلاد سارة', kind: 'event', cat: 'gifts', amount: 2000, baseAmount: 2000, date: '2026-10-31', repeat: 12, dom: 31 });
    S.tx.push({ id: 'r', ts: 2, type: 'reserve', dueId: 'b', dueDate: '2026-10-31', amount: 1000, date: '2026-10-08' },
      { id: 'x', ts: 3, type: 'exp', cat: 'gifts', amount: 250, note: 'طقم لسارة', date: '2026-10-08' }); save(); payDue('b'); });
  await fill(page, 'amount', 450); await submit(page);
  assert.deepEqual(await st(), [1550, 550, 8750]);
  // فتحت المناسبة وحفظتها (غيرت التصنيف مثلًا): الفاضل يفضل 1550 مش يرجع 2000
  await ev(page, () => eventForm('b')); await page.selectOption('#sheetBody [name="cat"]', 'food'); await submit(page);
  assert.deepEqual(await st(), [1550, 550, 8750]);
  await ev(page, () => payDue('b')); await fill(page, 'amount', 300); await submit(page);
  assert.deepEqual(await st(), [1250, 250, 8750]);
  // بيانات اتلخبطت قبل الإصلاح (الفاضل اترجع 1700): بيتصلح لوحده من الحركات
  await ev(page, () => { byId(S.dues, 'b').amount = 1700; save(); });
  assert.deepEqual(await st(), [1250, 250, 8750]);
  // شلت أكتر من الفاضل → "شايل زيادة" وزرار يرجّعها لرصيدك
  await ev(page, () => { S.tx.push({ id: 'r2', ts: 9, type: 'reserve', dueId: 'b', dueDate: '2026-10-31', amount: 1450, date: '2026-10-09' }); save(); ACT.tab({ tab: 'bills' }); ACT.sub({ k: 'bills', v: 'dues' }); });
  assert.match(await page.textContent('body'), /شايل زيادة/);
  await page.click('[data-act="unreserveExtra"]');
  assert.deepEqual(await st(), [1250, 1250, 7750]);
  // المصروف القديم (250 طقم) تربطه بالمناسبة من تعديله: يتطرح من فاضلها ومن المحجوز، والخزنة ما تتغيرش
  await ev(page, () => quickAdd({ tx: byId(S.tx, 'x') })); await page.selectOption('#sheetBody [name="ev"]', 'b'); await submit(page);
  assert.deepEqual(await st(), [1000, 1000, 8000]);
  // وتفك الربط تاني
  await ev(page, () => quickAdd({ tx: byId(S.tx, 'x') })); await page.selectOption('#sheetBody [name="ev"]', ''); await submit(page);
  assert.deepEqual(await st(), [1250, 1250, 7750]);
});

await test('جرد الفلوس: بتكتب الخزنة كلها (شامل المحجوز) والبرنامج بيطرح المحجوز لوحده', async page => {
  await ev(page, () => { S.cashCounts.push({ id: 'c', ts: 1, date: '2026-10-08', amount: 10000 });
    S.dues.push({ id: 'u', name: 'مدرسة', amount: 5000, baseAmount: 5000, date: '2026-12-15', repeat: 0 });
    S.tx.push({ id: 'r', ts: 2, type: 'reserve', dueId: 'u', dueDate: '2026-12-15', amount: 3000, date: '2026-10-08' }); save(); cashCount(); });
  assert.match(await page.textContent('#sheetBody'), /المفروض معاك 10,000/);
  await fill(page, 'amount', 10000); await submit(page);
  assert.deepEqual(await ev(page, () => [cashBalance().value, totalReserved(), S.tx.filter(t => t.type === 'exp').length]), [7000, 3000, 0]);
  // الخزنة فيها 9500 بس → 500 مصاريف ما اتسجلتش
  await ev(page, () => cashCount()); await fill(page, 'amount', 9500); await submit(page);
  assert.deepEqual(await ev(page, () => [cashBalance().value, totalReserved()]), [6500, 3000]);
});

await test('جرد الفلوس بعد جرد قديم (اتعمل بالطريقة القديمة): ما يسجّلش المحجوز كمصاريف', async page => {
  await ev(page, () => { S.dues.push({ id: 'u', name: 'سلفة', amount: 8000, baseAmount: 8000, date: '2026-12-01', repeat: 0 });
    S.tx.push({ id: 'r', ts: 1, type: 'reserve', dueId: 'u', dueDate: '2026-12-01', amount: 5000, date: '2026-10-05' });
    S.cashCounts.push({ id: 'old', ts: 2, date: '2026-10-08', amount: 8088 });   // جرد قديم: كتب الخزنة كلها
    save(); cashCount(); });
  await fill(page, 'amount', 8088); await submit(page);
  assert.deepEqual(await ev(page, () => [cashBalance().value, totalReserved(), S.tx.filter(t => t.type === 'exp').length]), [3088, 5000, 0]);
});

await test('دفع ميعاد من المحجوز: بيظهر في سطر المواعيد مش في الالتزامات الثابتة', async page => {
  await ev(page, () => { S.bills.push({ id: 'b', name: 'كهربا', amount: 1000, dueDay: 5 });
    S.dues.push({ id: 'u', name: 'سلفة', amount: 8000, baseAmount: 8000, date: '2026-12-01', repeat: 0 });
    S.tx.push({ id: 'r', ts: 1, type: 'reserve', dueId: 'u', dueDate: '2026-12-01', amount: 8000, date: '2026-10-05' }); save(); payDue('u'); });
  await fill(page, 'amount', 4000); await submit(page);
  const r = await ev(page, () => { const o = summary(VIEW); ACT.tab({ tab: 'home' });
    const line = [...document.querySelectorAll('.plan-line')].find(el => el.textContent.includes('مواعيد السداد'));
    return [o.billPlanned, o.duePaid, o.reservePlanned, line && line.querySelector('b.num').textContent.replace(/[^\d,]/g, '')]; });
  // الالتزامات الثابتة = الكهربا بس، وسطر المواعيد = 4000 اتدفعوا + 4000 لسه محجوزين
  assert.deepEqual(r, [1000, 4000, 4000, '8,000']);
});

await test('العيش خلص من أيام واشتريت كيس النهارده: المتوقع = الكيس، مش صفر', async page => {
  const r = await ev(page, () => {
    S.items.push({ id: 'b', name: 'عيش', group: 'تموين', base: 'PCS', pu: 'كيس', pf: 7, monthly: 56, price: 1.43 });
    // جرد 7 رغيفات من 10 أيام — بمعدل 56 في الشهر كانوا يخلصوا في أقل من 4 أيام
    S.counts.push({ id: 'c', ts: new Date('2026-09-29T09:00:00').getTime(), itemId: 'b', date: '2026-09-29', qty: 7 });
    S.tx.push({ id: 't', ts: Date.now(), type: 'exp', cat: 'house', itemId: 'b', qty: 7, amount: 10, date: todayS() });
    save(); const it = byId(S.items, 'b');
    return [+estStock(it).toFixed(2), shopList().find(x => x.it.id === 'b').have.toFixed(2)];
  });
  assert.deepEqual(r, [7, '7.00']);
  // ولو الشراء من يومين: الكيس يتحسب من يوم الشراء (7 − يومين استهلاك)
  const r2 = await ev(page, () => { const t = byId(S.tx, 't'); t.date = addDays(todayS(), -2); t.ts = new Date(t.date + 'T09:00:00').getTime(); save();
    return +estStock(byId(S.items, 'b')).toFixed(2); });
  const left = 7 - 56 / 30 * ((new Date('2026-10-09T10:00:00') - new Date('2026-10-07T09:00:00')) / 864e5);
  assert.ok(Math.abs(r2 - left) < 0.5, r2 + ' vs ' + left);
});

await test('صنف ما اتجردش خالص واشتريته: المتوقع = اللي اشتريته ناقص الاستهلاك من يوم الشراء', async page => {
  const r = await ev(page, () => {
    S.items.push({ id: 'rm', name: 'رمان', group: 'خضار وفاكهة', base: 'KG', pu: 'كيس', pf: 1, monthly: 3, price: 34 });
    S.tx.push({ id: 'b', ts: new Date('2026-10-08T10:00:00').getTime(), type: 'exp', cat: 'house', itemId: 'rm', qty: 1.74, amount: 60, date: '2026-10-08' });
    save(); return [+estStock(byId(S.items, 'rm')).toFixed(2)];
  });
  assert.equal(r[0], +(1.74 - 3 / 30).toFixed(2));   // يوم استهلاك
});

await test('شراء نص كيلو من صنف عبوته كيس كيلو: ضغطة "نص كيلو" والمبلغ يتحسب', async page => {
  await ev(page, () => { S.items.push({ id: 'tm', name: 'طماطم', group: 'خضار وفاكهة', base: 'KG', pu: 'كيس', pf: 1, monthly: 4, price: 20 }); save(); buyItem('tm'); });
  await page.click('#sheetBody [data-act="buyQuick"][data-q="0.5"]');
  assert.equal(await page.inputValue('#sheetBody [name="amount"]'), '10');
  assert.ok(await page.isVisible('#sheetWrap.open'), 'الشاشة تفضل مفتوحة');
  await submit(page);
  assert.deepEqual(await ev(page, () => { const x = S.tx.at(-1); return [x.qty, x.amount, x.u.n]; }), [0.5, 10, 'KG']);
});

await test('قايمة الشراء: الفرط (كيلو/لتر) بتقترح على قد الاستهلاك بالظبط، والعبوة المقفولة بعبوة كاملة', async page => {
  const r = await ev(page, () => {
    S.items.push({ id: 'tm', name: 'طماطم', group: 'خضار وفاكهة', base: 'KG', pu: 'كيس', pf: 1, monthly: 3.3, price: 20 },
      { id: 'zt', name: 'زيت', group: 'تموين', base: 'L', pu: 'زجاجة', pf: 0.8, monthly: 0.3, price: 100 },
      { id: 'sk', name: 'سكر', group: 'تموين', base: 'KG', pu: 'كيس', pf: 1, monthly: 3.3, price: 30, loose: false });
    ['tm', 'zt', 'sk'].forEach(id => S.counts.push({ id: 'c' + id, ts: 1, itemId: id, date: '2026-10-09', qty: 0 }));
    save(); const q = id => shopList().find(x => x.it.id === id).qty;
    return [q('tm'), q('zt'), q('sk'), shopQty(byId(S.items, 'tm'), 0.5), shopQty(byId(S.items, 'tm'), 1.5)];
  });
  // الطماطم طازة: 3.3 كيلو في الشهر على قد أسبوع = 0.77 بالظبط · الزيت عبوة 0.8 كاملة · السكر متعلّم "مش فرط" → 4 أكياس
  assert.deepEqual(r, [0.77, 0.8, 4, 'نص كيلو', 'كيلو ونص']);
  // من الصنف: تشيل علامة "فرط" فتتحفظ
  await ev(page, () => { itemForm('tm'); document.querySelectorAll('#sheetBody details').forEach(d => d.open = true); }); await page.uncheck('#sheetBody [name="loose"]'); await submit(page);
  assert.deepEqual(await ev(page, () => [byId(S.items, 'tm').loose, shopList().find(x => x.it.id === 'tm').qty]), [false, 1]);   // أسبوع = 0.77 → كيس كامل
});

await test('جرد أقل من اللي اتشرى النهارده: يسأل "قبل الشراء ولا بعده"، وجرد غلط يتمسح من الصنف', async page => {
  const est = () => ev(page, () => +estStock(byId(S.items, 'jb')).toFixed(2));
  await ev(page, () => { S.items.push({ id: 'jb', name: 'جبنة براميلي', group: 'ألبان وبروتين', base: 'KG', pu: 'طبق', pf: 1, monthly: 0.5, price: 200 });
    S.counts.push({ id: 'k0', ts: new Date('2026-10-05T09:00:00').getTime(), itemId: 'jb', date: '2026-10-05', qty: 0.2 });
    S.tx.push({ id: 'b', ts: Date.now() - 3600e3, type: 'exp', cat: 'house', itemId: 'jb', qty: 0.46, amount: 92, date: todayS() }); save(); countItem('jb'); });
  await fill(page, 'qty', '0'); await submit(page);
  assert.match(await page.textContent('#sheetBody'), /الجرد ده اتعمل امتى|قبل ما أشتري/);
  await submit(page);                                     // الافتراضي: قبل الشراء
  assert.equal(await est(), 0.46);
  // من الجرد الكبير: "بعد ما اشتريت" → اللي كتبته هو الموجود
  await ev(page, () => { ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'jard' }); });
  await page.fill('#jardForm input[data-item="jb"]', '0.1'); await page.click('[data-act="saveJard"]');
  if (!(await page.textContent('#sheetBody')).includes('قبل ما أشتري')) await submit(page);
  await page.click('#sheetBody input[name="when"][value="after"] + .evopt'); await submit(page);
  assert.equal(await est(), 0.1);
  // جرد اتسجل غلط: يتمسح من شاشة الصنف ويرجع اللي قبله
  await ev(page, () => { itemForm('jb'); document.querySelectorAll('#sheetBody details').forEach(d => d.open = true); });
  await page.click(`#sheetBody [data-act="delCount"][data-id="${await ev(page, () => S.counts.at(-1).id)}"]`);
  assert.equal(await est(), 0.46);
});

await test('"خلص؟" بعد شراء النهارده بيسأل، ومسودة جرد اتكتبت امبارح بتتسجّل بوقت كتابتها', async page => {
  const est = () => ev(page, () => { EPOCH++; return +estStock(byId(S.items, 'jb')).toFixed(2); });
  await ev(page, () => { S.items.push({ id: 'jb', name: 'جبنة', group: 'ألبان وبروتين', base: 'KG', pu: 'طبق', pf: 1, monthly: 0, price: 200 });
    S.counts.push({ id: 'k0', ts: new Date('2026-10-05T09:00:00').getTime(), itemId: 'jb', date: '2026-10-05', qty: 0.2 });
    S.tx.push({ id: 'b', ts: Date.now() - 3600e3, type: 'exp', cat: 'house', itemId: 'jb', qty: 0.46, amount: 92, date: todayS() }); save(); ACT.itemOut({ id: 'jb' }); });
  assert.match(await page.textContent('#sheetBody'), /قبل ما أشتري/);
  await submit(page);                                    // خلص قبل ما اشتري → الشراء فاضل
  assert.equal(await est(), 0.46);
  // مسودة: كتبت 0.1 امبارح 9 بليل، واشتريت 0.5 النهارده، وحفظت دلوقتي → الجرد امبارح والشراء بعده
  await ev(page, () => { S.counts = S.counts.filter(c => c.id === 'k0'); S.tx = []; save();
    localStorage.setItem(JDRAFT_KEY, JSON.stringify({ jb: { v: '0.1', u: 'base', t: new Date('2026-10-08T21:00:00').getTime() } }));
    S.tx.push({ id: 'b2', ts: Date.now() - 600e3, type: 'exp', cat: 'house', itemId: 'jb', qty: 0.5, amount: 100, date: todayS() }); save();
    ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'jard' }); });
  await page.click('[data-act="saveJard"]');
  if (await page.isVisible('#sheetWrap.open')) await submit(page);
  assert.deepEqual(await ev(page, () => S.counts.at(-1).date), '2026-10-08');
  assert.equal(await est(), 0.6);
});

await test('ترجّع فلوس من المحجوز لرصيدك (جزء أو الكل)', async page => {
  const st = () => ev(page, () => [Math.round(dueReserved(byId(S.dues, 'd'))), Math.round(cashBalance().value), Math.round(totalReserved())]);
  await ev(page, () => { S.cashCounts.push({ id: 'c', ts: 1, date: '2026-10-08', amount: 10000 });
    S.dues.push({ id: 'd', name: 'التأمين', amount: 3000, baseAmount: 3000, date: '2026-12-25', repeat: 0 });
    S.tx.push({ id: 'r', ts: 2, type: 'reserve', dueId: 'd', dueDate: '2026-12-25', amount: 2000, date: '2026-10-08' }); save(); dueForm('d'); });
  assert.deepEqual(await st(), [2000, 8000, 2000]);
  await page.click('#sheetBody [data-act="unreserve"]');
  assert.equal(await page.inputValue('#sheetBody [name="amount"]'), '2000');
  await fill(page, 'amount', 500); await submit(page);
  assert.deepEqual(await st(), [1500, 8500, 1500]);
});

await test('الدخل: نزل جزء (والباقي متوقع)، نزل أقل ("ده كله")، ومرتب الشهر الجاي نزل بدري', async page => {
  const sm = () => ev(page, () => { EPOCH++; const o = summary(periodOf(todayS())), n = summary(addMonths(periodOf(todayS()), 1));
    return { got: o.incReceived, exp: o.income, free: Math.round(o.free), nextGot: n.incReceived }; });
  await ev(page, () => { S.incomes.push({ id: 'sal', name: 'المرتب', amount: 10000, day: 1 });
    S.cashCounts.push({ id: 'c', ts: 1, date: '2026-10-01', amount: 0 }); save(); receiveIncome('sal'); });
  assert.equal(await page.inputValue('#sheetBody [name="forp"]'), '2026-10');
  await fill(page, 'amount', 6000); await submit(page);                 // نزل جزء — الافتراضي "لسه هينزل الباقي"
  let r = await sm();
  assert.deepEqual([r.got, r.exp], [6000, 10000]);
  assert.match(await page.textContent('body'), /نزل 6,000 من 10,000/);
  await ev(page, () => receiveIncome('sal'));
  assert.equal(await page.inputValue('#sheetBody [name="amount"]'), '4000');
  await fill(page, 'amount', 3500); await page.click('#sheetBody input[name="fin"][value="1"] + .evopt'); await submit(page);   // نزل أقل: ده كله
  r = await sm();
  assert.deepEqual([r.got, r.exp], [9500, 9500]);
  const free0 = r.free;
  // مرتب نوفمبر نزل بدري النهارده: بيتحسب لنوفمبر، والخزنة زادت بس "حر للصرف" ما يتغيرش
  await ev(page, () => receiveIncome('sal'));
  assert.equal(await page.inputValue('#sheetBody [name="forp"]'), '2026-11');
  await fill(page, 'amount', 10000); await submit(page);
  r = await sm();
  assert.deepEqual([r.got, r.exp, r.free, r.nextGot], [9500, 9500, free0, 10000]);
  assert.equal(await ev(page, () => S.tx.at(-1).forP), '2026-11');
  // جزء من مرتب الشهر الجاي (5000) وهصرف منه دلوقتي: يدخل في "حر للصرف"
  await ev(page, () => receiveIncome('sal'));
  assert.match(await page.textContent('#sheetBody [name="forp"] option:checked'), /ميعاده 1 نوفمبر|ميعاده .*نوفمبر.*بدري/);
  await fill(page, 'amount', 5000); await page.check('#sheetBody [name="useNow"]'); await submit(page);
  r = await sm();
  assert.deepEqual([r.free, r.nextGot], [free0 + 5000, 15000]);
  // من "+" دخل: تختار "المرتب" فيفتح نفس الشاشة
  await ev(page, () => quickAdd({ type: 'inc' })); await fill(page, 'amount', 100); await page.selectOption('#sheetBody [name="src"]', 'sal'); await submit(page);
  assert.match(await page.textContent('#sheetBody'), /لسه هينزل الباقي/);
});

await test('المرتب قبل ميعاده: تنبيه "لو نزل بدري سجّله" قبلها بأسبوع، ويتسجّل لشهره', async page => {
  // الشهر المالي بيبدأ يوم 1، والمرتب يوم 12 — النهارده 9
  await ev(page, () => { S.incomes.push({ id: 'sal', name: 'المرتب', amount: 10000, day: 12 }); save(); ACT.tab({ tab: 'home' }); });
  assert.match(await page.textContent('body'), /المرتب ميعاده[\s\S]*لو نزل بدري/);
  await ev(page, () => receiveIncome('sal'));
  assert.equal(await page.inputValue('#sheetBody [name="forp"]'), '2026-10');
  await submit(page);
  assert.deepEqual(await ev(page, () => { EPOCH++; const o = summary(periodOf(todayS())); return [o.incReceived, S.tx.at(-1).forP]; }), [10000, undefined]);
});

await test('فاتورة كل 3 شهور اتدفعت بدري: الجاية بعد 3 شهور من يوم الدفع (وتتعدّل)', async page => {
  await ev(page, () => { S.dues.push({ id: 'ph', name: 'فاتورة الأرضي', amount: 140, baseAmount: 140, date: '2026-11-09', repeat: 3, dom: 9 }); save(); payDue('ph'); });
  assert.equal(await page.inputValue('#sheetBody [name="next"]'), '2027-01-09');   // دفعت 9 أكتوبر → 9 يناير (مش 9 فبراير)
  await submit(page);
  assert.deepEqual(await ev(page, () => [byId(S.dues, 'ph').date, byId(S.dues, 'ph').amount]), ['2027-01-09', 140]);
  // في ميعادها (أو قبله بأيام): الجاية = الميعاد + 3 شهور، وتقدر تغيّرها
  await ev(page, () => { byId(S.dues, 'ph').date = '2026-10-12'; save(); payDue('ph'); });
  assert.equal(await page.inputValue('#sheetBody [name="next"]'), '2027-01-09');
  await page.fill('#sheetBody [name="next"]', '2027-01-20'); await submit(page);
  assert.equal(await ev(page, () => byId(S.dues, 'ph').date), '2027-01-20');
});

await test('التزام كل 3 شهور (الأرضي): بيتقسم على الشهور (حصة كل شهر)، والدفع بدري يتحسب لشهره، ونقل ميعاد قديم', async page => {
  const lines = p => ev(page, p => { EPOCH++; const o = summary(p ? addMonths(periodOf(todayS()), p) : periodOf(todayS())); return [o.billLines.map(l => l.b.name + (l.paidT.length ? '✓' : '')).join(','), Math.round(o.billPlanned)]; }, p);
  await ev(page, () => { ACT.tab({ tab: 'bills' }); billForm(); });
  await fill(page, 'name', 'الأرضي'); await fill(page, 'amount', 150);
  await page.selectOption('#sheetBody [name="every"]', '3'); await page.fill('#sheetBody [name="next"]', '2026-10-09'); await submit(page);
  assert.equal(await ev(page, () => [S.bills.length, S.dues.length].join()), '1,0');
  assert.deepEqual(await lines(0), ['الأرضي', 150]);          // أكتوبر: أول ميعاد ومفيش حاجة متجنّبة قبله → المبلغ كله
  assert.deepEqual(await lines(1), ['الأرضي', 50]);           // نوفمبر: حصة شهر
  assert.deepEqual(await lines(2), ['الأرضي', 50]);           // ديسمبر: حصة شهر
  assert.deepEqual(await lines(3), ['الأرضي', 50]);           // يناير: 150 − 100 اتجنّبوا في نوفمبر وديسمبر
  await ev(page, () => payBill(S.bills[0].id)); await submit(page);
  assert.deepEqual(await lines(0), ['الأرضي✓', 150]);
  // البيت بيتكلف كام: 150 ÷ 3
  assert.equal(await ev(page, () => Math.round(homeCost().lines.find(l => l.k === 'bill').v)), 50);
  // دفعت يناير بدري (النهارده): يتحسب ليناير، والفلوس خرجت في أكتوبر
  await ev(page, () => payBill(S.bills[0].id));
  assert.match(await page.textContent('#sheetBody'), /9 يناير/);
  await submit(page);
  assert.deepEqual(await lines(0), ['الأرضي✓', 300]);
  assert.equal(await ev(page, () => S.tx.at(-1).forP), '2027-01');
  // ميعاد سداد قديم بيتكرر اتدفع النهارده → ينقل للالتزامات والجاية بعد 3 شهور من الدفع
  await ev(page, () => { S.bills = []; S.tx = []; S.dues.push({ id: 'du', name: 'نت', amount: 300, baseAmount: 300, date: '2027-01-15', repeat: 3, dom: 15 });
    S.tx.push({ id: 'p', ts: 5, type: 'bill', dueId: 'du', amount: 300, date: '2026-10-09', duePrev: { date: '2026-10-15', amount: 300 } }); save(); ACT.tab({ tab: 'bills' }); ACT.sub({ k: 'bills', v: 'bills' }); });
  await page.click('[data-act="dueToBill"]');
  assert.deepEqual(await ev(page, () => [S.dues.length, S.bills[0].anchor, S.bills[0].every, S.tx[0].billId === S.bills[0].id]), [0, '2026-10-09', 3, true]);
  assert.deepEqual(await lines(0), ['نت✓', 300]);
});

await test('فاتورة كل 3 شهور في خطة الشهر الحالي: حصص الشهور اللي فاتت متجنّبة، والسطور بتتجمع صح قبل وبعد الدفع', async page => {
  const chk = () => ev(page, () => { EPOCH++; ACT.tab({ tab: 'home' }); const o = summary(VIEW);
    const nums = [...document.querySelectorAll('.plan-line')].map(el => { const k = el.querySelector('span').textContent; const v = el.querySelector('b.num') ? el.querySelector('b.num').textContent : '';
      return [k, +v.replace(/[^\d.]/g, '') * (v.trim().startsWith('−') ? -1 : 1)]; });
    const idx = nums.findIndex(([k]) => k.includes('متاح للمصروف'));
    return { top: Math.round(nums.slice(0, idx).reduce((a, [, v]) => a + v, 0)), avail: Math.round(o.varAvail), free: Math.round(o.free), prior: Math.round(o.billPrior), held: Math.round(o.billHeld), unrec: Math.round(o.unrecorded) }; });
  // الأرضي 150 كل 3 شهور، آخر ميعاد يوليو → أكتوبر ميعاده (اتجنّب أغسطس وسبتمبر = 100)
  await ev(page, () => { S.bills.push({ id: 'l', name: 'الأرضي', amount: 150, dueDay: 9, every: 3, anchor: '2026-07-09', createdAt: '2026-07-01' });
    S.cashCounts.push({ id: 'c0', ts: 1, date: '2026-09-30', amount: 5000 }); save(); });
  let r = await chk();
  assert.deepEqual([r.top, r.prior, r.held, r.unrec], [r.avail, 100, 100, 0]);
  const free0 = r.free;
  await ev(page, () => payBill('l')); await submit(page);
  r = await chk();
  assert.deepEqual([r.top, r.prior, r.held, r.unrec, r.free], [r.avail, 100, 0, 0, free0]);   // الدفع ما بيغيّرش "حر للصرف"
});

await test('شاشة الصنف بتوري الحسبة: جرد + اللي اشتريته − "خلص" = الاستهلاك، أو ليه بنستخدم التقديري', async page => {
  await ev(page, () => { S.items.push({ id: 'fr', name: 'فراخ بلدي', group: 'ألبان وبروتين', base: 'KG', monthly: 2, price: 140 });
    S.counts.push({ id: 'a', ts: new Date('2026-10-01T10:00:00').getTime(), itemId: 'fr', date: '2026-10-01', qty: 0.5 });
    S.tx.push({ id: 'b', ts: new Date('2026-10-03T10:00:00').getTime(), type: 'exp', cat: 'house', itemId: 'fr', qty: 2, amount: 280, date: '2026-10-03' }); save(); itemForm('fr'); });
  assert.match(await page.textContent('#sheetBody'), /جرد واحد بس/);
  await ev(page, () => closeSheet()); await ev(page, () => ACT.itemOut({ id: 'fr' }));   // "خلص" النهارده
  if (await page.isVisible('#sheetWrap.open')) await submit(page);
  await ev(page, () => itemForm('fr'));
  const txt = (await page.textContent('#sheetBody')).replace(/[\u2066\u2069]/g, '');
  assert.match(txt, /الحسبة: جرد .*\(0.5 KG\) \+ اشتريت 2 KG \(1 مرة\) − خلص .*\(0 KG\)/);
  assert.match(txt, /استهلكت 2.5 KG في 8 يوم/);
  assert.equal(await ev(page, () => +(learnedDaily(byId(S.items, 'fr')) * 30).toFixed(2)), 9.37);
});

await test('الاستهلاك من المشتريات لو لسه مفيش جردين (من غير ما نعتمد على التقدير)', async page => {
  const r = await ev(page, () => {
    S.items.push({ id: 'fr', name: 'فراخ', group: 'ألبان وبروتين', base: 'KG', monthly: 10, price: 140 });   // تقدير من الدماغ
    const b = (id, d, q) => S.tx.push({ id, ts: new Date(d + 'T12:00:00').getTime(), type: 'exp', cat: 'house', itemId: 'fr', qty: q, amount: q * 140, date: d });
    b('a', '2026-09-09', 1); b('b', '2026-09-19', 1.5); b('c', '2026-09-29', 1); b('d', '2026-10-09', 1);   // كل 10 أيام
    save(); const it = byId(S.items, 'fr'), x = dailyRate(it);
    return [x.src, +(x.v * 30).toFixed(2)];
  });
  // اتاكل 3.5 كيلو (كل اللي قبل آخر شراء) في 30 يوم = 3.5 في الشهر — مش الـ 10 اللي في التقدير
  assert.deepEqual(r, ['buys', 3.5]);
  await ev(page, () => itemForm('fr'));
  assert.match(await page.textContent('#sheetBody'), /من المشتريات: اشتريت 4 مرات/);
  // أول ما يبقى فيه جردين بينهم أسبوع، الجرد هو اللي بيحكم
  const r2 = await ev(page, () => { S.counts.push({ id: 'c1', ts: new Date('2026-09-20T10:00:00').getTime(), itemId: 'fr', date: '2026-09-20', qty: 1.5 },
    { id: 'c2', ts: new Date('2026-10-09T13:00:00').getTime(), itemId: 'fr', date: '2026-10-09', qty: 1 }); save(); return dailyRate(byId(S.items, 'fr')).src; });
  assert.equal(r2, 'learned');
});

await test('النت اتجدد قبل ميعاده: الدفعة بتتحسب للشهر الجاي، والشهر ده يفضل زي ما هو', async page => {
  const st = k => ev(page, k => { EPOCH++; const p = k ? addMonths(periodOf(todayS()), k) : periodOf(todayS()); return summary(p).billLines.map(l => l.b.name + (l.paidT.length ? '✓' : '✗')).join(); }, k);
  await ev(page, () => { S.bills.push({ id: 'n', name: 'النت', amount: 380, dueDay: 21 }); save(); payBill('n'); });
  assert.equal(await page.inputValue('#sheetBody [name="forp"]'), '2026-10');
  await submit(page);                                            // أكتوبر
  assert.deepEqual([await st(0), await st(1)], ['النت✓', 'النت✗']);
  await ev(page, () => billForm('n')); await page.click('#sheetBody [data-act="payBill"]');   // جدّدت نوفمبر بدري
  assert.equal(await page.inputValue('#sheetBody [name="forp"]'), '2026-11');
  await submit(page);
  assert.deepEqual([await st(0), await st(1)], ['النت✓', 'النت✓']);
  assert.equal(await ev(page, () => S.tx.at(-1).forP), '2026-11');
});

await test('مصروف "استوك البيت" من + : تختار الصنف والكمية فتتضاف للاستوك', async page => {
  await ev(page, () => { S.items.push({ id: 'jb', name: 'جبنة رومي', group: 'ألبان وبروتين', base: 'KG', pu: 'طبق', pf: 0.25, monthly: 1, price: 300 }); save(); quickAdd({}); });
  await fill(page, 'amount', 160);
  await page.click('#sheetBody .catpick input[value="house"] + span');
  assert.ok(await page.isVisible('#sheetBody [name="qitem"]'));
  await page.selectOption('#sheetBody [name="qitem"]', 'jb'); await page.selectOption('#sheetBody [name="qunit"]', 'base');
  await fill(page, 'qqty', 0.5); await submit(page);
  assert.deepEqual(await ev(page, () => { const x = S.tx.at(-1); return [x.cat, x.itemId, x.qty, x.amount, x.u.n, byId(S.items, 'jb').price]; }), ['house', 'jb', 0.5, 160, 'KG', 320]);
});

await test('مزامنة الإعدادات: كل إعداد الأحدث بتاعه يكسب (مش الإعدادات كلها مرة واحدة)', async page => {
  const r = await ev(page, () => {
    const remote = JSON.parse(JSON.stringify(S)), local = JSON.parse(JSON.stringify(S));
    remote.settings = Object.assign({}, remote.settings, { cycleDay: 1, bufferDays: 5, _mk: { bufferDays: 200 }, _m: 200 });
    local.settings = Object.assign({}, local.settings, { cycleDay: 25, bufferDays: 3, _mk: { cycleDay: 300, bufferDays: 100 }, _m: 300 });
    const m = mergeStates(remote, local).settings; return [m.cycleDay, m.bufferDays];
  });
  assert.deepEqual(r, [25, 5]);
  // تعديل إعداد بيعلّم عليه بوقته
  assert.ok(await ev(page, () => { S.settings.bufferDays = 7; save(); return S.settings._mk.bufferDays > 0; }));
});

await test('"خارج" نفس الرقم في الرئيسية والتقرير، حتى لو دفعت من فلوس كانت محجوزة من الشهر اللي فات', async page => {
  const r = await ev(page, () => {
    S.dues.push({ id: 'd', name: 'التأمين', amount: 3000, baseAmount: 3000, date: '2026-10-20', repeat: 0 });
    S.tx.push({ id: 'r', ts: 1, type: 'reserve', dueId: 'd', dueDate: '2026-10-20', amount: 3000, date: '2026-09-15' },
      { id: 'e', ts: 2, type: 'exp', cat: 'market', amount: 500, date: '2026-10-05' }); save(); payDue('d'); return true; });
  await submit(page);
  await ev(page, () => { ACT.tab({ tab: 'report' }); });
  const o = await ev(page, () => { EPOCH++; return summary(VIEW).outActual; });
  assert.equal(o, 500);   // الـ 3000 خرجوا من رصيدك في سبتمبر لما اتشالوا
  assert.match(await page.textContent('body'), /اتدفع من فلوس كانت محجوزة قبل كده/);
  assert.match(await page.textContent('#view'), /خارج\s*500 ج/);
});

await test('مراجعة بيانات حقيقية: جرد اتصحح بعدها بيومين، رصيد أول الشهر، التوابل فرط، ودخل بدري "هصرف منه"', async page => {
  // شامبو: جرد "2 لتر" غلط واتصلح بعد يومين لزجاجة (0.235)، وخلص بعد 17 يوم
  const r = await ev(page, () => {
    S.items.push({ id: 'sh', name: 'شامبو', group: 'عناية شخصية', base: 'L', pu: 'زجاجة', pf: 0.235, monthly: 0.235, price: 574 },
      { id: 'fl', name: 'فلفل اسود', group: 'توابل', base: 'KG', pu: 'كيس', pf: 1, monthly: 0.14, price: 200 });
    const at = s => new Date(s).getTime();
    S.counts.push({ id: 'a', ts: at('2026-09-20T15:00:00'), itemId: 'sh', date: '2026-09-20', qty: 2 }, { id: 'b', ts: at('2026-09-22T19:00:00'), itemId: 'sh', date: '2026-09-22', qty: 0.235 },
      { id: 'c', ts: at('2026-10-09T09:00:00'), itemId: 'sh', date: '2026-10-09', qty: 0 }, { id: 'f', ts: 1, itemId: 'fl', date: '2026-10-09', qty: 0 });
    save(); return [+(learnedDaily(byId(S.items, 'sh')) * 30).toFixed(2), shopList().find(x => x.it.id === 'fl').qty];
  });
  assert.deepEqual(r, [+(0.235 / (16 + 14 / 24) * 30).toFixed(2), 0.16]);   // 0.154 لفوق · مش 3 لتر في الشهر · والفلفل بالجرامات مش كيس كيلو
  // رصيد أول الشهر: أول جرد فلوس يوم 9 (من غير جرد قبل الشهر) → محسوب بالعكس، وبيظهر سطر لوحده مش "فلوس خرجت ومش متسجلة"
  const o = await ev(page, () => { S.incomes.push({ id: 'i', name: 'مرتب', amount: 10000, day: 1 });
    S.tx.push({ id: 'in', ts: 2, type: 'inc', incomeId: 'i', amount: 10000, date: '2026-10-01' }, { id: 'e', ts: 3, type: 'exp', cat: 'food', amount: 1000, date: '2026-10-03' });
    S.cashCounts.push({ id: 'cc', ts: 10, date: '2026-10-09', amount: 7000 }); save(); EPOCH++; const s = summary(VIEW); return [Math.round(s.opening), s.openingBack, Math.round(s.unrecorded)]; });
  assert.deepEqual(o, [-2000, true, 0]);
  await ev(page, () => ACT.tab({ tab: 'home' }));
  assert.match(await page.textContent('body'), /رصيد أول الشهر/);
  // دخل الشهر الجاي نزل بدري: من تعديله تعلّم "هصرف منه الشهر ده"
  const f0 = await ev(page, () => { S.tx.push({ id: 'er', ts: 20, type: 'inc', incomeId: 'i', amount: 3000, date: '2026-10-09', forP: '2026-11' }); save(); EPOCH++; return Math.round(summary(VIEW).free); });
  await ev(page, () => quickAdd({ tx: byId(S.tx, 'er') })); await page.check('#sheetBody [name="useNow"]'); await submit(page);
  assert.equal(await ev(page, () => { EPOCH++; return Math.round(summary(VIEW).free); }), f0 + 3000);
});

await test('شاشة الصنف قصيرة: الملخص والأزرار فوق، والحسبة والبيانات مقفولين', async page => {
  await ev(page, () => { S.items.push({ id: 'x', name: 'رز', group: 'تموين', base: 'KG', pu: 'كيس', pf: 1, monthly: 3, price: 35 });
    S.counts.push({ id: 'c', ts: 1, itemId: 'x', date: '2026-10-09', qty: 2 }); save(); itemForm('x'); });
  assert.ok(await page.isVisible('#sheetBody [data-act="buyItem"]') && await page.isVisible('#sheetBody [data-act="itemOut"]'));
  assert.ok(!(await page.isVisible('#sheetBody [name="price"]')), 'بيانات الصنف مقفولة');
  assert.match(await page.textContent('#sheetBody'), /عندك دلوقتي/);
  const h = await ev(page, () => document.querySelector('#sheetBody').scrollHeight);
  assert.ok(h < 600, 'الشاشة طويلة: ' + h);
  // الحفظ من غير ما تفتح البيانات ما يبوظش حاجة
  await submit(page);
  assert.deepEqual(await ev(page, () => { const i = byId(S.items, 'x'); return [i.name, i.monthly, i.price, i.pf]; }), ['رز', 3, 35, 1]);
});

await test('اليومية: الفلاتر مقفولة ورا زرار "فلتر"، واللي شغال منها بيبان ويتشال بضغطة', async page => {
  await ev(page, () => { S.tx.push({ id: 'a', ts: 1, type: 'exp', cat: 'food', amount: 50, date: '2026-10-08' }, { id: 'b', ts: 2, type: 'exp', cat: 'market', amount: 70, date: '2026-10-08' }); save(); ACT.tab({ tab: 'log' }); });
  assert.ok(!(await page.isVisible('#logCat')));
  await page.click('[data-act="logOpen"]'); await page.selectOption('#logCat', 'food');
  assert.equal(await ev(page, () => document.querySelectorAll('#logList [data-act="editTx"]').length), 1);
  await page.click('[data-act="logOpen"]');                        // اقفل اللوحة — الفلتر الشغال بيبان كـ chip
  assert.match(await page.textContent('#view'), /فلتر \(1\)/);
  await page.click('[data-act="logCatClear"]');
  assert.equal(await ev(page, () => document.querySelectorAll('#logList [data-act="editTx"]').length), 2);
});

await test('أشتري إيه متقسمة بالأقسام (زي الهايبر)، وتقدر ترجع لترتيب "اللي هيخلص الأول"', async page => {
  await ev(page, () => { S.items.push({ id: 'a', name: 'رز', group: 'تموين', base: 'KG', monthly: 3, price: 30 }, { id: 'b', name: 'لبن', group: 'ألبان', base: 'L', monthly: 10, price: 40 },
      { id: 'c', name: 'سكر', group: 'تموين', base: 'KG', monthly: 2, price: 35 }, { id: 'd', name: 'صابون', group: 'منظفات', base: 'PCS', monthly: 2, price: 20 });
    ['a', 'b', 'c', 'd'].forEach((id, i) => S.counts.push({ id: 'k' + id, ts: i + 1, itemId: id, date: '2026-10-09', qty: 0 })); save(); ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'shop' }); });
  const rows = () => ev(page, () => [...document.querySelectorAll('.tbl tr')].slice(1).map(tr => tr.classList.contains('shop-grp') ? '#' + tr.textContent.trim().split(' ')[0] : tr.querySelector('b').textContent));
  assert.deepEqual(await rows(), ['#تموين', 'رز', 'سكر', '#ألبان', 'لبن', '#منظفات', 'صابون']);
  await page.click('[data-act="shopSort"][data-v="urgent"]');
  assert.ok(!(await rows()).some(x => x.startsWith('#')));
});

await test('هدية من ضيوف (بيض): تتضاف للموجود من غير مصروف ومن غير ما السعر يتغيّر', async page => {
  await ev(page, () => { S.items.push({ id: 'egg', name: 'بيض', group: 'ألبان وبروتين', base: 'PCS', pu: 'طبق', pf: 30, monthly: 60, price: 4.5 });
    S.counts.push({ id: 'k', ts: Date.now() - 1000, itemId: 'egg', date: todayS(), qty: 10 }); save(); buyItem('egg'); });
  await fill(page, 'qty', 1); await page.check('#sheetBody [name="gift"]'); await submit(page);
  const r = await ev(page, () => { EPOCH++; const it = byId(S.items, 'egg'), x = S.tx.at(-1); return [x.qty, x.amount, x.gift, it.price, Math.round(estStock(it)), summary(VIEW).houseSpent]; });
  assert.deepEqual(r, [30, 0, true, 4.5, 40, 0]);
});

await test('لصق قايمة: جرد من ورقة وفاتورة كاملة — مطابقة الأسماء والوحدات (جرام/عبوة) والسعر، والمش متطابق يتعلّم', async page => {
  await ev(page, () => { S.items.push({ id: 's', name: 'سكر', group: 'تموين', base: 'KG', pu: 'كيس', pf: 1, monthly: 2, price: 37 },
      { id: 'z', name: 'زيت عافية', group: 'تموين', base: 'L', pu: 'زجاجة', pf: 2.2, monthly: 1.1, price: 100 },
      { id: 'q', name: 'علبة قشطة', group: 'ألبان', base: 'KG', pu: 'علبة', pf: 0.11, monthly: 0.22, price: 200 },
      { id: 'k', name: 'كمون', group: 'توابل', base: 'KG', pu: 'كيس', pf: 1, monthly: 0.08, price: 180 }); save(); });
  const p = await ev(page, () => parseListText('سكر 2 كيلو 74\nزيت | 1 | زجاجة | 104\nعلبة قشطه ٢\nكمون 50 جرام 9\nمناديل 2 120\n١. شاي 3'));
  assert.deepEqual(p.map(r => [r.name, r.qty, r.price, r.unit]), [['سكر', 2, 74, 'كيلو'], ['زيت', 1, 104, 'زجاجة'], ['علبة قشطه', 2, null, ''], ['كمون', 50, 9, 'جرام'], ['مناديل', 2, 120, ''], ['شاي', 3, null, '']]);
  // فاتورة
  await ev(page, () => importStart('buy'));
  await page.fill('#sheetBody [name="txt"]', 'سكر 2 كيلو 74\nزيت | 1 | زجاجة | 104\nكمون 50 جرام 9\nمناديل 2 120');
  await submit(page);
  assert.match(await page.textContent('#sheetBody'), /مناديل/);
  assert.match(await page.textContent('#sheetBody [data-imptotal]'), /307/);
  await submit(page);
  const r = await ev(page, () => S.tx.filter(t => t.grp).map(t => [t.itemId || t.cat, +(t.qty || 0).toFixed(3), t.amount]));
  assert.deepEqual(r, [['s', 2, 74], ['z', 2.2, 104], ['k', 0.05, 9], ['market', 0, 120]]);
  assert.equal(await ev(page, () => byId(S.items, 'k').price), 180);   // 9 ج لـ 50 جرام = 180 للكيلو
  // جرد من ورقة
  await ev(page, () => importStart('jard'));
  await page.fill('#sheetBody [name="txt"]', 'سكر 1.5\nعلبة قشطة 2 علبة\nحاجة غريبة 4');
  await submit(page); await submit(page);
  if (await page.isVisible('#sheetWrap.open')) await submit(page);
  const c = await ev(page, () => S.counts.map(x => [x.itemId, +x.qty.toFixed(3)]));
  assert.deepEqual(c, [['s', 1.5], ['q', 0.22]]);
});

await test('الفاصلة العشرية: ١,١ = 1.1 و0,250 = 0.25، و1,500 = 1500 (من غير ما يقرا 1,1 كـ 11)', async page => {
  const r = await ev(page, () => ['١,١', '1,1', '٠,٢٥٠', '0,250', '1,500', '12,5', '1،5', '1.5', '١٢٣', '2,000', '15000'].map(num));
  assert.deepEqual(r, [1.1, 1.1, 0.25, 0.25, 1500, 12.5, 1.5, 1.5, 123, 2000, 15000]);
});

await test('الشهر الجديد بعد ما قبضت جزء من مرتبه بدري: مايتحسبش مرتين (مفيش "فلوس خرجت ومش متسجلة" وهمية)', async page => {
  const r = await ev(page, () => {
    S.incomes.push({ id: 'd', name: 'شغل جانبي', amount: 9000, day: 10 });
    // جرد سبتمبر، و5000 من مرتب أكتوبر نزلوا 25 سبتمبر واتصرفوا ("هصرف منه")
    S.cashCounts.push({ id: 'c', ts: 1, date: '2026-09-20', amount: 3000 });
    S.tx.push({ id: 'e', ts: 2, type: 'inc', incomeId: 'd', amount: 5000, date: '2026-09-25', forP: '2026-10', useNow: true },
      { id: 'x', ts: 3, type: 'exp', cat: 'food', amount: 6000, date: '2026-09-28' });
    save(); EPOCH++; const o = summary(VIEW);
    return [Math.round(o.opening), Math.round(o.unrecorded), o.incReceived, Math.round(o.incPending), Math.round(o.free)];
  });
  // رصيد أول أكتوبر في الخزنة 2000، بس الـ5000 دول من دخل أكتوبر → رصيد أول الشهر = −3000، والدخل فاضل منه 4000
  assert.deepEqual(r.slice(0, 4), [-3000, 0, 5000, 4000]);
});

await test('تقرير الشهر: دوسة على سطر في "الفلوس راحت فين" بتفتح تفاصيله (مجمّعة بالاسم + الحركات)', async page => {
  await ev(page, () => { S.tx.push({ id: 'a', ts: 1, type: 'exp', cat: 'cafe', amount: 50, note: 'قهوة', date: '2026-10-03' }, { id: 'b', ts: 2, type: 'exp', cat: 'cafe', amount: 70, note: 'قهوة', date: '2026-10-05' },
      { id: 'c', ts: 3, type: 'exp', cat: 'cafe', amount: 30, note: 'عصير', date: '2026-10-06' }, { id: 'd', ts: 4, type: 'exp', cat: 'food', amount: 99, date: '2026-10-06' });
    if(!S.cats.find(c => c.id === 'cafe')) S.cats.push({ id: 'cafe', name: 'كافيه', icon: '☕' }); save(); ACT.tab({ tab: 'report' }); });
  await page.click('.cat-row[data-k="cafe"]');
  const txt = await page.textContent('#sheetBody');
  assert.match(txt, /150 ج في 3 حركة/); assert.match(txt, /قهوة × 2/);
  assert.equal(await ev(page, () => document.querySelectorAll('#sheetBody [data-act="editTx"]').length), 3);
});

await test('الجرد: 0.03+0.1 بيتجمع، و"اللي لسه ما اتجردش بس" بيخبّي اللي اتكتب', async page => {
  await ev(page, () => { S.items.push({ id: 'm', name: 'مكرونة', group: 'تموين', base: 'KG', monthly: 1, price: 40 }, { id: 'r', name: 'رز', group: 'تموين', base: 'KG', monthly: 2, price: 35 });
    save(); ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'jard' }); });
  await page.fill('#jardForm input[data-item="m"]', '0.03+0.1'); await page.dispatchEvent('#jardForm input[data-item="m"]', 'input');
  assert.match(await page.textContent('#jardForm .jard-row.filled .jsum'), /= 0.13/);
  await page.click('[data-act="jardOnlyEmpty"]');
  assert.ok(!(await page.isVisible('#jardForm input[data-item="m"]')) && await page.isVisible('#jardForm input[data-item="r"]'));
  await page.click('[data-act="jardOnlyEmpty"]');
  await page.click('[data-act="saveJard"]'); if (await page.isVisible('#sheetWrap.open')) await submit(page);
  assert.equal(await ev(page, () => +S.counts.find(c => c.itemId === 'm').qty.toFixed(3)), 0.13);
  // بعد الحفظ: ترجع للجرد و"اللي لسه ما اتجردش" لسه بيخبّي اللي اتجرد النهاردة، والعدد صح
  await ev(page, () => { S.items.push({ id: 'z', name: 'زيت', group: 'زيوت', base: 'L', monthly: 1 }); save(); ACT.sub({ k: 'stock', v: 'jard' }); });
  assert.match(await page.textContent('[data-l="jardLeft"]'), /\(2\)/);
  await page.click('[data-act="jardOnlyEmpty"]');
  assert.deepEqual(await page.$$eval('#jardForm .jard-row', a => a.filter(r => r.offsetParent).map(r => r.dataset.nm)), ['رز', 'زيت']);
  await page.focus('#jardForm input[data-item="z"]'); await page.keyboard.type('0.');   // لسه بيكتب: الصف يفضل ظاهر
  assert.equal(await page.isVisible('#jardForm input[data-item="z"]'), true);
  await page.keyboard.type('5');
  await page.focus('#jardForm input[data-item="r"]'); await page.waitForTimeout(50);   // خرج منه: يتخبّى هو ومجموعته
  assert.equal(await page.isVisible('[data-g="زيوت"]'), false);   // المجموعة كلها اتجردت فاتخبّت
  assert.match(await page.textContent('[data-l="jardLeft"]'), /\(1\)/);
});

await test('أشتري إيه: عدد أيام بتختاره، ونسكافيه أكياس "فرط" بيتشرى بالكيس ويفضل متعلّم، وعلامات السلة', async page => {
  await ev(page, () => { S.items.push({ id: 'n', name: 'نسكافيه 3x1', group: 'تموين', base: 'PCS', pu: 'علبة', pf: 24, monthly: 24, price: 6 }, { id: 'r', name: 'رز', group: 'تموين', base: 'KG', pu: 'كيس', pf: 1, monthly: 3, price: 35 });
    S.counts.push({ id: 'c', ts: 1, itemId: 'n', date: '2026-10-09', qty: 20 }, { id: 'd', ts: 2, itemId: 'r', date: '2026-10-09', qty: 0 }); save(); itemForm('n'); document.querySelectorAll('#sheetBody details').forEach(d => d.open = true); });
  await page.check('#sheetBody [name="loose"]'); await submit(page);
  await ev(page, () => { itemForm('n'); document.querySelectorAll('#sheetBody details').forEach(d => d.open = true); });
  assert.ok(await page.isChecked('#sheetBody [name="loose"]'), 'علامة الفرط لازم تفضل بعد الحفظ');
  await ev(page, () => { closeSheet(); ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'shop' }); ACT.cover({ v: 'days' }); });
  await page.click('[data-act="coverN"][data-n="15"]');
  // 15 يوم + 3 احتياطي: نسكافيه 14.4 − 20 عندك = مش محتاج · رز 1.8 كيلو → 2 كيس
  let r = await ev(page, () => shopList().filter(x => x.qty > 0).map(x => [x.it.id, x.qty]));
  assert.deepEqual(r, [['r', 2]]);
  await ev(page, () => ACT.coverN({ n: 30 }));
  r = await ev(page, () => shopList().filter(x => x.qty > 0).map(x => [x.it.id, x.qty]));
  assert.deepEqual(r, [['n', 7], ['r', 4]]);      // (30 يوم + 3 احتياطي) × 24/30 − 20 = 6.4 → 7 أكياس مش علبة كاملة
  // علامة السلة
  await page.click('[data-act="shopTick"][data-id="r"]');
  assert.match(await page.textContent('#view'), /في السلة 1 من 2/);
  assert.ok(await ev(page, () => document.querySelector('tr[data-id="r"]').classList.contains('ticked')));
  await ev(page, () => buyMany());
  assert.deepEqual(await ev(page, () => [document.querySelector('#sheetBody [name="k_r"]').checked, document.querySelector('#sheetBody [name="k_n"]').checked]), [true, false]);
});

await test('قايمة الشراء: زرار "فرط / عبوة" جنب الصنف بيغيّر طريقة الحساب على طول', async page => {
  await ev(page, () => { S.items.push({ id: 'n', name: 'نشا', group: 'تموين', base: 'KG', pu: 'كيس', pf: 1, monthly: 0.5, price: 40 });
    S.counts.push({ id: 'c', ts: 1, itemId: 'n', date: '2026-10-09', qty: 0.08 }); save(); ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'shop' }); });
  const q = () => ev(page, () => shopList().find(x => x.it.id === 'n').qty);
  assert.equal(await q(), 1);                                   // عبوة كاملة (كيس كيلو)
  assert.match(await page.textContent('[data-act="toggleLoose"][data-id="n"]'), /كيس/);
  await page.click('[data-act="toggleLoose"][data-id="n"]');
  assert.equal(await q(), 0.47);                                // فرط: 0.5 × 33/30 − 0.08
  assert.match(await page.textContent('[data-act="toggleLoose"][data-id="n"]'), /فرط/);
});

await test('اشتريتهم: الكميات والأسعار بتتحفظ لو خرجت ورجعت، الوحدة بتتغيّر من السطر، وتضيف صنف مش في القايمة', async page => {
  await ev(page, () => { S.items.push({ id: 'k', name: 'كاتشب', group: 'تموين', base: 'KG', pu: 'كيس', pf: 0.285, monthly: 0.3, price: 175 },
      { id: 's', name: 'سكر', group: 'تموين', base: 'KG', pu: 'كيس', pf: 1, monthly: 2, price: 30 }, { id: 'x', name: 'خل', group: 'تموين', base: 'L', pu: 'زجاجة', pf: 1, monthly: 0.1, price: 25 });
    S.counts.push({ id: 'a', ts: 1, itemId: 'k', date: '2026-10-09', qty: 0 }, { id: 'b', ts: 2, itemId: 's', date: '2026-10-09', qty: 0 }, { id: 'c', ts: 3, itemId: 'x', date: '2026-10-09', qty: 1 });
    save(); buyMany(); });
  await fill(page, 'q_s', 1); await fill(page, 'c_s', 30);
  await page.selectOption('#sheetBody [name="u_k"]', 'base');          // الكاتشب فرط بالكيلو
  await fill(page, 'q_k', 0.2); await fill(page, 'c_k', 40);
  await ev(page, () => closeSheet());
  await ev(page, () => buyMany());                                     // رجعت: كل اللي كتبته موجود
  assert.deepEqual(await ev(page, () => ['q_s', 'c_s', 'q_k', 'c_k', 'u_k'].map(n => document.querySelector(`#sheetBody [name="${n}"]`).value)), ['1', '30', '0.2', '40', 'base']);
  await page.selectOption('#sheetBody [data-bmadd]', 'x');             // خل مش في القايمة
  await fill(page, 'q_x', 1); await fill(page, 'c_x', 25);
  assert.equal(await page.inputValue('#sheetBody [name="q_s"]'), '1');
  await submit(page);
  const r = await ev(page, () => S.tx.filter(t => t.itemId).map(t => [t.itemId, +t.qty.toFixed(3), t.amount, t.u.n]).sort());
  assert.deepEqual(r, [['k', 0.2, 40, 'KG'], ['s', 1, 30, 'كيس'], ['x', 1, 25, 'زجاجة']]);
  assert.equal(await ev(page, () => localStorage.getItem(KEY + '::buyDraft')), null);
});

await test('تقسيم المرتب: لله %، البيت والشغل مبلغ — بيتخصموا في الخطة، وصرفهم ما ياكلش من الفائض، والسطور بتتجمع صح', async page => {
  await ev(page, () => { S.incomes.push({ id: 'i', name: 'مرتب', amount: 20000, day: 1 });
    if(!S.cats.find(c => c.id === 'work')) S.cats.push({ id: 'work', name: 'مصروفات العمل', icon: '💼' });
    S.tx.push({ id: 'in', ts: 1, type: 'inc', incomeId: 'i', amount: 20000, date: '2026-10-01' }, { id: 'w', ts: 2, type: 'exp', cat: 'work', amount: 300, date: '2026-10-03' },
      { id: 'f', ts: 3, type: 'exp', cat: 'food', amount: 200, date: '2026-10-04' });
    S.cashCounts.push({ id: 'c', ts: 0, date: '2026-09-30', amount: 0 }); save(); ACT.tab({ tab: 'home' }); splitForm(); });
  await ev(page, () => { SPLIT.B = [{ id: 'a', name: 'لله', icon: '🤲', pct: 2.5, cats: ['charity'] }, { id: 'w', name: 'الشغل', icon: '💼', amount: 1000, cats: ['work'] }]; SPLIT.draw(); });
  await submit(page);
  const r = await ev(page, () => { EPOCH++; ACT.tab({ tab: 'home' }); const o = summary(VIEW);
    const nums = [...document.querySelectorAll('.plan-line')].map(el => { const v = el.querySelector('b.num').textContent; return [el.querySelector('span').textContent, +v.replace(/[^\d.]/g, '') * (v.trim().startsWith('−') ? -1 : 1)]; });
    const idx = nums.findIndex(([k]) => k.includes('الفائض'));
    return { lines: o.bucketLines.map(l => [l.b.name, Math.round(l.budget), l.spent]), top: Math.round(nums.slice(0, idx).reduce((a, [, v]) => a + v, 0)), avail: Math.round(o.varAvail), varSpent: o.varSpent, free: Math.round(o.free), cat: !!S.cats.find(c => c.id === 'charity') };
  });
  assert.deepEqual(r.lines, [['لله', 500, 0], ['الشغل', 1000, 300]]);
  assert.equal(r.top, r.avail);
  assert.equal(r.varSpent, 200);                 // مصروف الشغل مش من الفائض
  assert.equal(r.free, 20000 - 300 - 200 - 500 - 700);   // الخزنة 19500 − (لله 500 + باقي الشغل 700) = 18300
  assert.ok(r.cat, 'تصنيف "صدقة ولله" اتعمل');
});

await test('نصايح التقرير أول الشهر: مفيش ضرب في 30÷الأيام، الحاجة اللي مرة واحدة مش "معدل"، والقفزة الكبيرة في السعر = صنف مختلف', async page => {
  const r = await ev(page, () => {
    // سبتمبر: خروجات 100 × 10، ومتنوع 100، واستوك 3000
    for(let i = 1; i <= 10; i++) S.tx.push({ id: 'f' + i, ts: i, type: 'exp', cat: 'fun', amount: 100, date: '2026-09-' + String(i * 2).padStart(2, '0') });
    S.tx.push({ id: 'o0', ts: 20, type: 'exp', cat: 'other', amount: 100, date: '2026-09-05' },
      { id: 'h0', ts: 21, type: 'exp', cat: 'house', amount: 3000, date: '2026-09-03' });
    // أكتوبر لحد يوم 9: اشتراك سنوي 700 + 100، خروجة كبيرة 400 + 200، وشروة استوك 2500
    S.tx.push({ id: 'o1', ts: 30, type: 'exp', cat: 'other', amount: 700, date: '2026-10-01', note: 'الاشتراك السنوي' },
      { id: 'o2', ts: 31, type: 'exp', cat: 'other', amount: 100, date: '2026-10-03' },
      { id: 'f20', ts: 32, type: 'exp', cat: 'fun', amount: 400, date: '2026-10-02' },
      { id: 'f21', ts: 33, type: 'exp', cat: 'fun', amount: 200, date: '2026-10-05' },
      { id: 'h1', ts: 34, type: 'exp', cat: 'house', amount: 2500, date: '2026-10-02' });
    // نفس الاسم بس منتج تاني: 70 ← 191 (مش غلا)، وصنف غلي فعلًا 100 ← 120
    S.items.push({ id: 'n', name: 'جبنة', group: 'ألبان', base: 'PCS', pu: 'علبة', pf: 16, price: 4 },
      { id: 'z', name: 'زيت', group: 'تموين', base: 'L', pu: 'زجاجة', pf: 1, price: 100 });
    S.tx.push({ id: 'n1', ts: 40, type: 'exp', cat: 'house', itemId: 'n', qty: 16, amount: 70, date: '2026-09-11' },
      { id: 'n2', ts: 41, type: 'exp', cat: 'house', itemId: 'n', qty: 16, amount: 191, date: '2026-10-04' },
      { id: 'z1', ts: 42, type: 'exp', cat: 'house', itemId: 'z', qty: 1, amount: 100, date: '2026-09-11' },
      { id: 'z2', ts: 43, type: 'exp', cat: 'house', itemId: 'z', qty: 1, amount: 120, date: '2026-10-04' });
    save(); EPOCH++;
    return insights(VIEW).map(a => a[1] + ' ' + a[2].replace(/<[^>]+>/g, ''));
  });
  const all = r.join('\n');
  assert.ok(!/ماشي على/.test(all), all);                 // 9 أيام بس: مفيش توقع لآخر الشهر
  assert.ok(!/استوك البيت.*(ماشي|أعلى)/.test(all), all); // الاستوك بالجملة مش بيتضرب
  assert.ok(/متنوع: صرفت فيه 800 لحد دلوقتي، أكتر من الشهر اللي فات كله \(100\) — أكبرها الاشتراك السنوي/.test(all), all);
  assert.ok(/🔍 سعر جبنة \(70 ← 191/.test(all), all);
  assert.ok(/أسعار زادت: زيت \+20%/.test(all) && !/أسعار زادت:.*جبنة/.test(all), all);
  // يوم 20: الخروجة الكبيرة (400) بتتحسب مرة، والباقي بس اللي بيتضرب → 400 + 200×31/20 = 710 (مش 600×31/20 = 930)
  const p = await ev(page, () => { const o = summary(VIEW); o.isCurrent = true; const e = elapsedDays; elapsedDays = () => 20;
    try{ return Math.round(projT(o.T.filter(t => t.cat === 'fun'), o, 300)); } finally { elapsedDays = e; } });
  assert.equal(p, 710);
});

await test('سجل الصنف: الجرد والشراء في جدول واحد، الأحدث فوق، وزرار "اعرض الأقدم" بيجيب الباقي', async page => {
  await ev(page, () => {
    S.items.push({ id: 'k', name: 'كابوتشا', group: 'تموين', base: 'PCS', pu: 'قطعة', pf: 1, price: 15 });
    for(let i = 0; i < 7; i++){
      const d = '2026-09-' + String(10 + i * 2).padStart(2, '0');
      S.tx.push({ id: 'b' + i, ts: Date.parse(d + 'T10:00:00'), type: 'exp', cat: 'house', itemId: 'k', qty: 1, amount: 15, date: d });
      S.counts.push({ id: 'c' + i, ts: Date.parse(d + 'T20:00:00'), itemId: 'k', date: d, qty: i % 2 ? 0 : 0.5 });
    }
    save(); itemForm('k');
  });
  await page.evaluate(() => document.querySelector('.sheet details').open = true);
  const rows = () => page.$$eval('[data-l="hist"] .ihist-row', a => a.map(r => r.dataset.k + ':' + r.dataset.id));
  const r1 = await rows();
  assert.equal(r1.length, 12);
  assert.deepEqual(r1.slice(0, 2), ['c:c6', 'b:b6']);      // الأحدث فوق
  assert.equal(r1[11], 'b:b1');                             // أقدم واحد من الـ12 تحت
  await page.click('[data-act="histAll"]');
  const r2 = await rows();
  assert.equal(r2.length, 14); assert.equal(r2[0], 'c:c6'); assert.equal(r2[13], 'b:b0');
  assert.equal(await page.$$eval('[data-l="hist"]', a => a.length), 1);
  assert.equal(await page.$('[data-act="histAll"]'), null);
  assert.ok(/خلص/.test(await page.textContent('[data-l="hist"]')));
});

await test('"من بياناتي الحقيقية بس": التقدير اللي من الدماغ مش بيتحسب، واللي خلص من غير بيانات يدخل القايمة بعبوة', async page => {
  const r = await ev(page, () => {
    S.items.push({ id: 'g', name: 'تخمين', group: 'تموين', base: 'KG', pu: 'كيس', pf: 1, monthly: 5, price: 50 },
      { id: 'o', name: 'خلص', group: 'تموين', base: 'KG', pu: 'كيس', pf: 1, monthly: 2, price: 30 });
    S.counts.push({ id: 'a', ts: 1, itemId: 'g', date: '2026-10-09', qty: 1 }, { id: 'b', ts: 2, itemId: 'o', date: '2026-10-09', qty: 0 });
    save(); const before = shopList().filter(x => x.qty > 0).map(x => x.it.id);
    ACT.realOnly(); EPOCH++;
    const after = shopList().filter(x => x.qty > 0).map(x => [x.it.id, x.qty, x.unknownOut]);
    return { before, after, src: dailyRate(byId(S.items, 'g')).src };
  });
  assert.deepEqual(r.before, ['g', 'o']);
  assert.deepEqual(r.after, [['o', 1, true]]);   // التخمين اتشال، واللي خلص فضل بكيس
  assert.equal(r.src, 'none');
});

await test('من البيانات الحقيقية بس: شاشة الصنف من غير خانة "بتستهلك كام"، والحفظ ما يبوّظش الرقم القديم', async page => {
  await ev(page, () => { S.settings.realOnly = true; S.items.push({ id: 'x', name: 'رز', group: 'تموين', base: 'KG', pu: 'كيس', pf: 1, monthly: 3, price: 35 }); save(); itemForm('x'); document.querySelectorAll('#sheetBody details').forEach(d => d.open = true); });
  assert.equal(await ev(page, () => !!document.querySelector('#sheetBody [name="monthly"]')), false);
  await fill(page, 'price', 40); await submit(page);
  assert.deepEqual(await ev(page, () => [byId(S.items, 'x').monthly, byId(S.items, 'x').price]), [3, 40]);
  await ev(page, () => itemForm()); await fill(page, 'name', 'سكر'); await submit(page);
  assert.equal(await ev(page, () => S.items.find(i => i.name === 'سكر').monthly), 0);
});

await test('شراء بوحدتين مختلفتين (جركن 4 لتر وزجاجة 0.6): التعديل بيعرض كل واحد بوحدته، والاستوك صح', async page => {
  await ev(page, () => { S.items.push({ id: 'sb', name: 'صابون سايل', group: 'منظفات', base: 'L', pu: 'جركن', pf: 4, monthly: 2, price: 30, alt: [{ pu: 'زجاجة', pf: 0.6 }] });
    S.counts.push({ id: 'k', ts: 1, itemId: 'sb', date: '2026-10-09', qty: 0 }); save(); buyItem('sb'); });
  await fill(page, 'qty', 1); await fill(page, 'amount', 120); await submit(page);                     // جركن
  await ev(page, () => buyItem('sb')); await page.selectOption('#sheetBody [name="bu"]', 'alt0');
  await fill(page, 'qty', 1); await fill(page, 'amount', 25); await submit(page);                      // زجاجة
  assert.deepEqual(await ev(page, () => [S.tx.map(t => t.qty), +estStock(byId(S.items, 'sb')).toFixed(2)]), [[4, 0.6], 4.6]);
  // تعديل الزجاجة: تظهر "1 زجاجة" مش "0.15 جركن"، وتغييرها لـ 2 زجاجة = 1.2 لتر
  await ev(page, () => quickAdd({ tx: S.tx[1] }));
  assert.equal(await page.inputValue('#sheetBody [name="qty"]'), '1');
  assert.match(await page.textContent('#sheetBody [name="qu"] option:checked'), /زجاجة/);
  await fill(page, 'qty', 2); await submit(page);
  assert.deepEqual(await ev(page, () => S.tx.map(t => t.qty)), [4, 1.2]);
  // شراء قديم من غير وحدة متسجلة: يظهر بالمقياس (لتر) — مش بيتلخبط مع الجركن
  await ev(page, () => { delete S.tx[0].u; save(); quickAdd({ tx: S.tx[0] }); });
  assert.equal(await page.inputValue('#sheetBody [name="qty"]'), '4');
  await page.selectOption('#sheetBody [name="qu"]', { label: 'جركن (4 L)' });
  assert.equal(await page.inputValue('#sheetBody [name="qty"]'), '1');
});

await test('مواعيد السداد: تشيل كام في الشهر، والدفع من المحجوز من غير ما يتخصم مرتين', async page => {
  const r = await ev(page, () => {
    S.cashCounts.push({ id: 'c', ts: 1, date: '2026-10-08', amount: 10000 });
    S.dues.push({ id: 'u', name: 'المدرسة', amount: 12000, baseAmount: 12000, date: '2027-09-01', repeat: 12 });
    S.dues.push({ id: 'v', name: 'تأمين', amount: 3000, baseAmount: 3000, date: '2026-12-15', repeat: 0 });
    save();
    const per = [duePerMonth(S.dues[0], periodOf(todayS())), duePerMonth(S.dues[1], periodOf(todayS()))].map(Math.round);
    S.tx.push({ id: 'r', ts: 2, type: 'reserve', dueId: 'v', dueDate: '2026-12-15', amount: 1000, date: '2026-10-09' }); save();
    const afterReserve = cashBalance().value;
    return { per, afterReserve };
  });
  assert.deepEqual(r, { per: [1000, 1000], afterReserve: 9000 });
  await ev(page, () => payDue('v')); await submit(page);
  const after = await ev(page, () => ({ bal: cashBalance().value, paid: byId(S.dues, 'v').paidOn, reserved: totalReserved() }));
  assert.deepEqual(after, { bal: 7000, paid: '2026-10-09', reserved: 0 });
});

await test('خطة الديون: الأقساط + الدفعات بتواريخ', async page => {
  const r = await ev(page, () => {
    S.debts.push({ id: 'd1', name: 'تلاجة', total: 6000, monthly: 1500, dueDay: 10 });
    S.debts.push({ id: 'd2', name: 'خالي', total: 20000, monthly: 0, dueDay: 1 });
    S.dues.push({ id: 'p1', debtId: 'd2', amount: 10000, date: '2026-12-15' }, { id: 'p2', debtId: 'd2', amount: 10000, date: '2027-03-15' });
    save();
    return debtPlan(0).rows.map(x => x.d.name + ':' + monthLabelFromNow(x.end));
  });
  assert.deepEqual(r, ['تلاجة:يناير 2027', 'خالي:مارس 2027']);
});

await test('الأهداف والجمعية: المطلوب الشهري وميعاد القبض', async page => {
  const r = await ev(page, () => {
    S.goals.push({ id: 'g', name: 'العربية', target: 850000, initial: 120000, deadline: '2027-12', monthly: 0 });
    S.goals.push({ id: 'j', kind: 'gameya', name: 'جمعية', monthly: 2000, months: 10, start: '2026-10', target: 20000, deadline: '2027-07' });
    save();
    return [Math.round(goalRequired(S.goals[0])), goalPlanMonthly(S.goals[1])];
  });
  assert.deepEqual(r, [48667, 2000]);   // (850,000 − 120,000) ÷ 15 شهر (أكتوبر 2026 ← ديسمبر 2027)
});

await test('جمعية بتقبض بدري (اسم 2): شهر القبض في الكاش فلو، والقسط بيكمّل بعد القبض لحد آخر شهر', async page => {
  await ev(page, () => { ACT.tab({ tab: 'goals' }); gameyaForm(); });
  await fill(page, 'name', 'جمعية 5000'); await fill(page, 'monthly', 5000); await fill(page, 'months', 10);
  await page.selectOption('#sheetBody [data-mp="start"][data-mpk="y"]', '2026'); await page.selectOption('#sheetBody [data-mp="start"][data-mpk="m"]', '10');
  await page.selectOption('#sheetBody [name="turn"]', '2');
  assert.match(await page.textContent('#sheetBody [data-gm]'), /هتقبض 50,000 ج في نوفمبر 2026 — وبتكمّل القسط لحد يوليو 2027/);
  await page.selectOption('#sheetBody [name="day"]', '10');
  await submit(page);
  const g = await ev(page, () => { const g = S.goals[0]; return [g.turn, g.day, gPayP(g), g.deadline]; });
  assert.deepEqual(g, [2, 10, '2026-11', '2027-07']);
  // الكاش فلو: قسط يوم 10 كل شهر، والقبض +50,000 يوم 10 نوفمبر
  const F = await ev(page, () => forecast(70, false).pts.flatMap(p => p.ev.map(e => [p.date, Math.round(e.a), e.n])).filter(x => /جمعية/.test(x[2])));
  assert.deepEqual(F.map(x => [x[0], x[1]]), [['2026-10-10', -5000], ['2026-11-10', 5000 * 10], ['2026-11-10', -5000], ['2026-12-10', -5000]]);
  // دفع قسط أكتوبر وقبض بدري (بنغيّر الترتيب لاسم 1 عشان النهارده أكتوبر)
  await ev(page, () => { const g = S.goals[0]; g.turn = 1; S.tx.push({ id: 'q1', ts: 1, type: 'save', goalId: g.id, amount: 5000, date: '2026-10-09' }); save(); });
  assert.match(await page.textContent('#view'), /قبضت الجمعية/);
  await page.click('[data-act="gameyaPayout"]');
  const r = await ev(page, () => { const g = S.goals[0]; return [!!g.gotOn, !!g.doneOn, gPaid(g), goalMonthlyAt(g, '2026-11'), goalMonthlyAt(g, '2027-07'), goalMonthlyAt(g, '2027-08'), Math.round(cashBalance().value)]; });
  assert.deepEqual(r.slice(0, 6), [true, false, 5000, 5000, 5000, 0]);
  assert.match(await page.textContent('#view'), /قبضت النهاردة — فاضل 9 قسط \(45,000 ج\)/);
  assert.match(await page.textContent('#view'), /دفعت القسط/);
});

await test('فلوس ليا: التقسيط على دفعات والاستلام', async page => {
  await ev(page, () => { ACT.tab({ tab: 'bills' }); ACT.sub({ k: 'bills', v: 'recv' }); });
  await page.click('[data-act="recvForm"]');
  await fill(page, 'name', 'أحمد'); await fill(page, 'total', '20000'); await fill(page, 'first', '2026-11-01'); await fill(page, 'count', '4');
  await submit(page);
  const sched = await ev(page, () => S.recvs[0].sched.map(x => x.date + ':' + x.amount));
  assert.deepEqual(sched, ['2026-11-01:5000', '2026-12-01:5000', '2027-01-01:5000', '2027-02-01:5000']);
  await ev(page, () => recvGet(S.recvs[0].id)); await submit(page);
  assert.equal(await ev(page, () => recvRemaining(S.recvs[0])), 15000);
});

await test('المحافظ: التحويل والرسوم والجرد لكل محفظة', async page => {
  const r = await ev(page, () => {
    S.wallets.push({ id: 'wb', name: 'البنك', icon: '🏦' });
    S.cashCounts.push({ id: 'c1', ts: 1, date: '2026-10-08', amount: 2000 }, { id: 'c2', ts: 2, date: '2026-10-08', amount: 10000, walletId: 'wb' });
    S.tx.push({ id: 'x', ts: 3, type: 'xfer', from: 'wb', to: 'w_main', amount: 1000, date: '2026-10-09' });
    S.tx.push({ id: 'f', ts: 4, type: 'exp', cat: 'other', amount: 5, walletId: 'wb', date: '2026-10-09' });
    save();
    const B = cashBalance();
    return { cash: B.wallets[0].value, bank: B.wallets[1].value, total: B.value, out: summary(VIEW).outActual };
  });
  assert.deepEqual(r, { cash: 3000, bank: 8995, total: 11995, out: 5 });
});

await test('كذا حاجة مع بعض: تسجيل فاتورة، ومسحها كلها، والتراجع', async page => {
  await ev(page, () => ACT.seedItems());
  await page.click('.fab'); await page.click('[data-act="qaMulti"]');
  const row = i => page.locator('#mlines .ml-row').nth(i);
  await row(0).locator('[data-f="amount"]').pressSequentially('120');
  await row(1).locator('[data-f="cat"]').selectOption('house');
  await row(1).locator('[data-f="item"]').selectOption({ label: 'رز' });
  await row(1).locator('[data-f="qty"]').fill('3');
  await row(1).locator('[data-f="amount"]').pressSequentially('120');
  await submit(page);
  const r = await ev(page, () => ({ n: S.tx.length, grp: new Set(S.tx.map(t => t.grp)).size, riceQty: S.tx.find(t => t.itemId).qty }));
  assert.deepEqual(r, { n: 2, grp: 1, riceQty: 3 });
  await ev(page, () => ACT.delGroup({ id: S.tx[0].grp }));
  assert.equal(await ev(page, () => S.tx.length), 0);
  await page.click('#undoBar button');
  assert.equal(await ev(page, () => S.tx.length), 2);
});

await test('حدود التصنيفات: تنبيه عند 80%', async page => {
  const r = await ev(page, () => {
    S.cats.find(c => c.id === 'food').limit = 1000;
    S.tx.push({ id: 'a', ts: 1, type: 'exp', cat: 'food', amount: 850, date: '2026-10-05' }); save();
    return limitMsg('food');
  });
  assert.equal(r.bad, false);
  assert.match(r.t, /85%/);
});

await test('الكاش فلو: بيكتشف العجز قبل المرتب', async page => {
  const r = await ev(page, () => {
    S.incomes.push({ id: 'i1', name: 'المرتب', amount: 15000, day: 25 });
    S.bills.push({ id: 'b', name: 'إيجار', amount: 4000, dueDay: 12 });
    S.cashCounts.push({ id: 'c', ts: 1, date: '2026-10-08', amount: 3000 });
    save();
    const F = forecast(30, false);
    return { neg: F.firstNeg && F.firstNeg.date, payday: F.pts.find(x => x.ev.some(e => e.n.includes('المرتب'))).date };
  });
  assert.deepEqual(r, { neg: '2026-10-12', payday: '2026-10-25' });
});

await test('محتاج كام لحد آخر الشهر: أقل رصيد قبل المرتب، وظاهر في الرئيسية وبرّاها', async page => {
  const r = await ev(page, () => {
    S.incomes.push({ id: 'i1', name: 'المرتب', amount: 15000, day: 25 });
    S.bills.push({ id: 'b', name: 'إيجار', amount: 4000, dueDay: 12 });
    S.cashCounts.push({ id: 'c', ts: 1, date: '2026-10-08', amount: 3000 });
    S.tx.push({ id: 'e', ts: 2, type: 'exp', cat: 'other', amount: 700, date: '2026-10-09' });   // متوسط 100 في اليوم (7 أيام)
    save(); ACT.tab({ tab: 'home' });
    const n = monthEndNeed(), home = $('.hero-need').innerText;
    ACT.tab({ tab: 'log' });
    return { end: n.end, days: n.days, short: Math.round(n.short), minDate: n.minDate, endBal: Math.round(n.endBal),
      home: /محتاج 3,200/.test(home) && /جاي 15,000/.test(home), mini: /ناقصك 3,200/.test($('.hero-mini').innerText) };
  });
  assert.deepEqual(r, { end: '2026-10-31', days: 22, short: 3200, minDate: '2026-10-24', endBal: 11100, home: true, mini: true });
});

await test('لحد آخر الشهر: الاستوك بالجملة والمناسبات وفرق الخزنة مش داخلين في المصروف اليومي — الاستوك من قايمة الشراء', async page => {
  const r = await ev(page, () => {
    S.cashCounts.push({ id: 'c', ts: 1, date: '2026-10-08', amount: 5000 });
    S.tx.push({ id: 'e', ts: 2, type: 'exp', cat: 'other', amount: 700, date: '2026-10-09' },
      { id: 'h', ts: 3, type: 'exp', cat: 'house', amount: 3000, date: '2026-10-09' },
      { id: 'g', ts: 4, type: 'exp', cat: 'gifts', amount: 1400, date: '2026-10-09' },
      { id: 'd', ts: 5, type: 'exp', cat: 'cashdiff', cashDiff: '-', amount: 500, date: '2026-10-09' });
    save(); ACT.tab({ tab: 'home' });
    const n = monthEndNeed(), home = $('.hero-need').innerText;
    ACT.tab({ tab: 'cash' }); const cash = $('#view').innerText;
    return { daily: n.daily.v, house: Math.round(n.house) === Math.round(summary(periodOf(todayS())).houseToBuy),
      home: /مصروف يومي 22 يوم × 100/.test(home), cash: /اختار هتصرف في إيه/.test(cash) && /ضيفها في المواعيد/.test(cash) };
  });
  assert.deepEqual(r, { daily: 100, house: true, home: true, cash: true });
});

await test('لحد آخر الشهر: بتختار البنود وتكتب مبلغ لباقي الشهر والحسبة بتتغير', async page => {
  const r = await ev(page, () => {
    S.cashCounts.push({ id: 'c', ts: 1, date: '2026-10-08', amount: 5000 });
    S.tx.push({ id: 'e', ts: 2, type: 'exp', cat: 'other', amount: 700, date: '2026-10-09' },
      { id: 'f', ts: 3, type: 'exp', cat: 'fun', amount: 1400, date: '2026-10-09' },
      { id: 'g', ts: 4, type: 'exp', cat: 'gifts', amount: 700, date: '2026-10-09' });
    save(); ACT.tab({ tab: 'cash' });
    const a = Math.round(monthEndNeed().spend);                     // (700 + 1400) / 7 × 22 = 6,600 — من غير الهدايا
    $('[data-act="fcCat"][data-id="fun"]').click();                  // شيل الخروجات
    const b = Math.round(monthEndNeed().spend);                      // 100 × 22 = 2,200
    const inp = $('[data-fcamt="gifts"]'); inp.value = '800'; inp.dispatchEvent(new Event('change', { bubbles: true }));   // مناسبة بـ800 — بتدخل لوحدها
    const c = Math.round(monthEndNeed().spend);
    const cardOk = /محتاج|مكفي/.test($('[data-l="fcPick"]').innerText);
    ACT.fcReset();
    return { a, b, c, cardOk, back: Math.round(monthEndNeed().spend) };
  });
  assert.deepEqual(r, { a: 6600, b: 2200, c: 3000, cardOk: true, back: 6600 });
});

await test('الخضار والفاكهة ما يزيدوش عن الأيام الباقية (من غير النهاردة)، والأسبوع يختفي لو فاضل أقل', async page => {
  const r = await ev(page, () => {
    S.items.push({ id: 'v', name: 'طماطم', group: 'خضار', base: 'KG', monthly: 30, price: 10, fresh: true });
    S.settings.coverMode = 'period'; S.settings.freshDays = 30; save();
    const a = [coverDays(), freshDays()];
    ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'shop' });
    const chips = [...document.querySelectorAll('[data-act="freshDays"]')].map(b => b.textContent.trim());
    return { a, chips };
  });
  assert.deepEqual(r, { a: [22, 22], chips: ['3 يوم', '5 يوم', 'أسبوع', '10 يوم', 'لآخر الشهر'] });
  await page.clock.setFixedTime(new Date('2026-10-26T10:00:00'));
  const r2 = await ev(page, () => { EPOCH++; render(); return { a: [coverDays(), freshDays()], chips: [...document.querySelectorAll('[data-act="freshDays"]')].map(b => b.textContent.trim()) }; });
  assert.deepEqual(r2, { a: [5, 5], chips: ['3 يوم', 'لآخر الشهر'] });
});

await test('سلفة جديدة: الفلوس بتزيد الرصيد ومش بتتحسب دخل، والدين بيتسجل عليك', async page => {
  await ev(page, () => { S.cashCounts.push({ id: 'c', ts: 1, date: '2026-10-08', amount: 1000 }); save(); debtForm(); });
  await fill(page, 'name', 'أحمد'); await fill(page, 'total', '3000'); await fill(page, 'monthly', '1000');
  await page.check('[name="borrowNow"]'); await submit(page);
  const r = await ev(page, () => {
    const d = S.debts[0], o = summary(periodOf(todayS()));
    ACT.tab({ tab: 'log' });
    return { bal: cashBalance().value, rem: debtRemaining(d), inc: o.incReceived, log: /استلفت من: أحمد/.test($('#view').innerText) };
  });
  assert.deepEqual(r, { bal: 4000, rem: 3000, inc: 0, log: true });
});

await test('عداد الكهرباء: المعدل من القراءات والشحنات، يكفي لحد إمتى، وتشحن بكام لآخر الشهر', async page => {
  const r = await ev(page, () => {
    S.bills.push({ id: 'el', name: 'كهرباء', amount: 150, dueDay: 1 });
    const now = Date.now(), D = 864e5;
    S.meter = [{ id: 'a', ts: now - 10 * D, date: addDays(todayS(), -10), bal: 100 }, { id: 'b', ts: now - 2 * D, date: addDays(todayS(), -2), bal: 60 }];
    S.tx.push({ id: 't', ts: now - 6 * D, type: 'bill', billId: 'el', amount: 200, date: addDays(todayS(), -6) });   // شحن 200 في النص
    save(); ACT.tab({ tab: 'home' });
    const m = meterInfo();   // استهلاك (100 + 200 − 60) ÷ 8 = 30 في اليوم · دلوقتي 60 − 30×2 = 0
    return { rate: Math.round(m.rate.v), est: Math.round(m.est), need: m.needR, card: /اشحن بحوالي/.test($('[data-l="meter"]').innerText),
      ev: forecast(5).pts.some(x => x.ev.some(e => /شحن/.test(e.n))),
      plan: Math.round(summary(periodOf(todayS())).billLines.find(l => l.b.id === 'el').planned), next: Math.round(summary(addMonths(periodOf(todayS()), 1)).billLines.find(l => l.b.id === 'el').planned) };
  });
  // من النهاردة 10 الصبح لآخر يوم 31 أكتوبر = 22.58 يوم × 30 = 677 → 680 · الخطة: شحنت 200 + 677 · نوفمبر 30 × 30
  assert.deepEqual(r, { rate: 30, est: 0, need: 680, card: true, ev: true, plan: 877, next: 900 });
  // الرصيد أكتر من الشهر: لسه تشحن صفر، والشهر الجاي = الشهر كله ناقص اللي هيفضل
  const r2 = await ev(page, () => {
    S.tx = S.tx.filter(t => !(t.billId === 'el' && t.id !== 't'));   // نشيل شحنة الـ700 اللي فوق
    S.tx.push({ id: 't2', ts: Date.now(), type: 'bill', billId: 'el', amount: 1000, date: todayS() }); save(); EPOCH++;   // شحن 1000 (المعدل زي ما هو 30)
    const L = p => summary(p).billLines.find(l => l.b.id === 'el'), m = meterInfo();
    ACT.tab({ tab: 'bills' });
    return { left: Math.round(L(periodOf(todayS())).left), next: Math.round(L(addMonths(periodOf(todayS()), 1)).left), after: Math.round(m.after), ok: /الرصيد يكفي لآخر الشهر/.test($('#view').innerText) };
  });
  // 1000 − 30 × 22.58 = 323 هيفضل · نوفمبر 30 × 30 − 323 = 577
  assert.deepEqual(r2, { left: 0, next: 577, after: 323, ok: true });
  await ev(page, () => ACT.meterTop()); await fill(page, 'amount', '700'); await submit(page); await page.waitForTimeout(300);
  assert.equal(await ev(page, () => !!$('#sheetBody [name="bal"]')), true);   // بعد الشحن بيسأل عن الرصيد
});

await test('مقارنة الأسعار الشهرية: متوسط السعر كل شهر، الفرق، سلة الشهر، والترتيب', async page => {
  const r = await ev(page, () => {
    S.items.push({ id: 'r', name: 'رز', group: 'تموين', base: 'KG', price: 30 }, { id: 'z', name: 'زيت', group: 'تموين', base: 'L', pu: 'زجاجة', pf: 0.8, price: 80 });
    S.tx.push({ id: 'a', ts: 1, type: 'exp', cat: 'house', itemId: 'r', qty: 5, amount: 150, date: '2026-09-05' },
      { id: 'b', ts: 2, type: 'exp', cat: 'house', itemId: 'r', qty: 2, amount: 70, date: '2026-10-02' }, { id: 'c', ts: 3, type: 'exp', cat: 'house', itemId: 'r', qty: 2, amount: 74, date: '2026-10-05' },
      { id: 'd', ts: 4, type: 'exp', cat: 'house', itemId: 'z', qty: 1.6, amount: 160, date: '2026-09-10' }, { id: 'e', ts: 5, type: 'exp', cat: 'house', itemId: 'z', qty: 0.8, amount: 76, date: '2026-10-03' });
    S.settings.itemView = 'prices'; save(); ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v: 'items' });
    const P = [periodOf('2026-08-15'), periodOf('2026-09-15'), periodOf('2026-10-05')], rows = priceRows(P), R = id => rows.find(x => x.it.id === id);
    const bk = basketIdx(rows, 1, 2);
    const names = () => [...document.querySelectorAll('.ptbl-r[data-id]')].map(x => x.dataset.id);
    const first = names(); ACT.ptblSort({ v: 'chg' }); const second = names();
    return { rz: Math.round(R('r').m[2].p), rzChg: Math.round(R('r').chg), zt: R('z').m[2].p, ztChg: Math.round(R('z').chg), bk: Math.round(bk.pct * 10) / 10, first, second };
  });
  // رز أكتوبر (70 + 74) ÷ 4 = 36 مقابل 30 → +20% · زيت 76 للزجاجة مقابل 80 → −5% · السلة: 220 مدفوعة بدل 120 + 80 = 200 → +10%
  assert.deepEqual(r, { rz: 36, rzChg: 20, zt: 76, ztChg: -5, bk: 10, first: ['r', 'z'], second: ['z', 'r'] });
});

await test('الحسابات المتخزنة مؤقتًا بتتحدّث بعد أي تسجيل', async page => {
  const a = await ev(page, () => summary(VIEW).varSpent);
  await page.click('.fab'); await fill(page, 'amount', '70'); await submit(page);
  assert.deepEqual([a, await ev(page, () => summary(VIEW).varSpent)], [0, 70]);
});

await test('كل الصفحات بتتعرض من غير أخطاء', async page => {
  for (const t of ['home', 'log', 'stock', 'bills', 'goals', 'report', 'cash', 'settings']) await ev(page, tab => ACT.tab({ tab }), t);
  for (const v of ['jard', 'shop']) await ev(page, v => { ACT.tab({ tab: 'stock' }); ACT.sub({ k: 'stock', v }); }, v);
  for (const v of ['dues', 'debts', 'recv']) await ev(page, v => { ACT.tab({ tab: 'bills' }); ACT.sub({ k: 'bills', v }); }, v);
});

await test('الدمج: التعديل الأحدث على أي جهاز هو اللي بيفضل', async page => {
  const r = await ev(page, () => {
    S.goals.push({ id: 'g', name: 'عربية', target: 100, deadline: '2027-12' }); save();
    const remote = JSON.parse(JSON.stringify(S));               // نسخة الشيت قبل التعديل
    byId(S.goals, 'g').start = '2027-01'; save();                // تعديل هنا بعدها
    remote.goals.push({ id: 'g2', name: 'تاني', target: 5, deadline: '2027-12' });   // وحاجة جديدة اتضافت من جهاز تاني
    const m = mergeStates(remote, S);
    // والعكس: لو الجهاز التاني عدّل بعدنا، تعديله هو اللي يكسب
    const remote2 = JSON.parse(JSON.stringify(S)); remote2.goals[0].name = 'عربية جديدة'; remote2.goals[0]._m = Date.now() + 5000;
    const m2 = mergeStates(remote2, S);
    return [byId(m.goals, 'g').start, m.goals.length, byId(m2.goals, 'g').name];
  });
  assert.deepEqual(r, ['2027-01', 2, 'عربية جديدة']);
});

await test('زرار التحديث: بيزامن الأول وبعدين يعيد تحميل الصفحة من غير ما حاجة تضيع', async page => {
  const SYNC = URL_ + 'exec';
  Object.assign(FAKE, { value: null, updatedAt: 0, delay: 0, posts: 0 });
  await ev(page, sync => { S.settings.syncUrl = sync; S.settings.syncSecret = ''; save(); }, SYNC);
  await page.waitForTimeout(500);
  await page.click('.fab'); await fill(page, 'amount', '33'); await submit(page);
  await Promise.all([page.waitForEvent('load'), page.click('#refreshBtn')]);
  await page.waitForTimeout(300);
  assert.deepEqual([await ev(page, () => S.tx.map(t => t.amount)), txCount(FAKE.value)], [[33], 1]);
});

await test('المزامنة: جهاز جديد وهو بيحمّل ما يمسحش الشيت، والدمج ما يضيّعش حاجة، والمسح ما يترفعش', async page => {
  const SYNC = URL_ + 'exec';
  const tx = Array.from({ length: 40 }, (_, i) => ({ id: 'r' + i, ts: i, type: 'exp', cat: 'food', amount: 10, date: '2026-10-05' }));
  Object.assign(FAKE, { value: JSON.stringify({ v: 1, updatedAt: 1000, settings: { cycleDay: 1 }, tx }), updatedAt: 1000, delay: 2000, posts: 0 });
  // موبايل جديد فاضي، المزامنة متوصلة، والشيت بطيء — والمستخدم بيسجل مصروف قبل ما التحميل يخلص
  await ev(page, sync => { S.settings.syncUrl = sync; S.settings.syncSecret = ''; persist(); pullRemote(false); }, SYNC);
  await page.click('.fab'); await fill(page, 'amount', '55'); await submit(page);
  await page.waitForTimeout(1200);
  assert.equal(FAKE.posts, 0, 'رفع قبل ما يخلص التحميل من الشيت');
  await page.waitForTimeout(3000);
  assert.equal(await ev(page, () => S.tx.length), 41, 'الموبايل لازم يبقى فيه بيانات الشيت + المصروف الجديد');
  assert.equal(txCount(FAKE.value), 41, 'الشيت لازم يبقى فيه الكل');
  FAKE.delay = 0;
  // المسح على الجهاز ما يترفعش تلقائي فوق الشيت
  await ev(page, sync => { S = fresh(); S.settings.syncUrl = sync; S.updatedAt = Date.now(); persist(); pushRemote(false); }, SYNC);
  await page.waitForTimeout(1200);
  assert.equal(txCount(FAKE.value), 41, 'نسخة فاضية اترفعت فوق الشيت');
});

// جهازين حقيقيين (متصفحين) على نفس الشيت
async function device(){
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); page.on('dialog', d => d.accept());
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await page.goto(URL_); return { ctx, page };
}
const amounts = () => JSON.parse(FAKE.value || '{"tx":[]}').tx.map(t => t.amount).sort((a, b) => a - b);
const addExp = (page, a) => ev(page, a => { S.tx.push({ id: 'e' + a, ts: Date.now(), type: 'exp', cat: 'food', amount: a, date: todayS() }); save(); }, a);
const settle = page => page.waitForFunction(() => !syncBusy && !syncTimer, null, { timeout: 8000 }).catch(() => {}).then(() => page.waitForTimeout(2200));
async function syncTest(name, fn){
  Object.assign(FAKE, { value: null, updatedAt: 0, delay: 0, postDelay: 0, posts: 0 });
  const A = await device(), B = await device();
  try{ await fn(A.page, B.page); console.log('  ✅', name); passed++; }
  catch(e){ console.log('  ❌', name, '\n     ', e.message.split('\n').slice(0, 10).join('\n      ')); failed++; }
  await A.ctx.close(); await B.ctx.close();
}
const connect = (page, a) => ev(page, url => { S.settings.syncUrl = url; S.settings.syncSecret = ''; save(); pullRemote(true); }, URL_ + 'exec');

await syncTest('مزامنة جهازين: كل جهاز يسجّل، والشيت فيه الاتنين (مفيش حد يكتب فوق التاني)', async (A, B) => {
  await addExp(A, 1); await connect(A); await settle(A);
  await connect(B); await settle(B);
  await addExp(A, 11); await settle(A);
  await addExp(B, 22); await settle(B);
  assert.deepEqual(amounts(), [1, 11, 22]);
  await ev(A, () => pullRemote(false)); await settle(A);
  assert.deepEqual(await ev(A, () => S.tx.map(t => t.amount).sort((a, b) => a - b)), [1, 11, 22]);
});

await syncTest('تسجيل وإحنا بنرفع: التسجيل التاني بيترفع بعدها', async (A) => {
  await addExp(A, 1); await connect(A); await settle(A);
  FAKE.postDelay = 1500;
  await addExp(A, 11); await A.waitForTimeout(1800);   // الرفع بدأ وبطيء
  await addExp(A, 22);
  FAKE.postDelay = 0; await A.waitForTimeout(5000); await settle(A);
  assert.deepEqual(amounts(), [1, 11, 22]);
});

await syncTest('توصيل المزامنة على جهاز فيه دخل وفواتير بس ما يمسحهمش', async (A, B) => {
  await addExp(A, 5); await connect(A); await settle(A);
  await ev(B, () => { S.incomes.push({ id: 'in', name: 'مرتب', amount: 1000, day: 1 }); S.bills.push({ id: 'bl', name: 'نت', amount: 100, dueDay: 5 }); save(); });
  await connect(B); await settle(B);
  assert.deepEqual(await ev(B, () => [S.incomes.length, S.bills.length, S.tx.length]), [1, 1, 1]);
});

await syncTest('شاشة تعديل مفتوحة والمزامنة جت: التعديل ما يضيعش', async (A, B) => {
  await addExp(A, 100); await connect(A); await settle(A);
  await connect(B); await settle(B);
  await ev(B, () => quickAdd({ tx: S.tx.find(t => t.amount === 100) }));
  await addExp(A, 7); await settle(A);              // جهاز تاني رفع وانا فاتح الشاشة
  await ev(B, () => pullRemote(false)); await B.waitForTimeout(500);
  await fill(B, 'amount', 250); await submit(B); await settle(B); await B.waitForTimeout(1500); await settle(B);
  assert.deepEqual(await ev(B, () => S.tx.map(t => t.amount).sort((a, b) => a - b)), [7, 250]);
  assert.deepEqual(amounts(), [7, 250]);
});

await syncTest('التراجع بيرجّع المتمسوح بس، وما يمسحش اللي اتسجل بعده — وما يرجعش يتمسح من جهاز تاني', async (A, B) => {
  await addExp(A, 1); await addExp(A, 2); await connect(A); await settle(A);
  await connect(B); await settle(B);
  await ev(A, () => ACT.delTx({ id: 'e1' })); await A.waitForTimeout(100);
  await addExp(A, 77);
  await ev(A, () => ACT.undo()); await settle(A);
  assert.deepEqual(await ev(A, () => S.tx.map(t => t.amount).sort((a, b) => a - b)), [1, 2, 77]);
  await ev(B, () => pullRemote(false)); await settle(B);
  await addExp(B, 3); await settle(B);
  assert.deepEqual(amounts(), [1, 2, 3, 77]);
});

await syncTest('مسح حاجات كتير بإيدك بيترفع عادي (مش بيتقفل كـ"الشيت أكبر")', async (A) => {
  for (let i = 1; i <= 12; i++) await ev(A, i => S.tx.push({ id: 'x' + i, ts: i, type: 'exp', cat: 'food', amount: i, date: todayS(), grp: i > 9 ? 'g' : undefined }), i);
  await ev(A, () => save()); await connect(A); await settle(A);
  await ev(A, () => ACT.delGroup({ id: 'g' })); await settle(A); await A.waitForTimeout(1000); await settle(A);
  assert.equal(amounts().length, 9);
});

await browser.close();
server.close();
console.log(`\n${passed} نجح · ${failed} فشل`);
process.exit(failed ? 1 : 0);
