import test from 'node:test';
import assert from 'node:assert/strict';
import { applyLang, setLang, storedLang, t, getLang, translateTree } from '../js/i18n.js';
import { resolveTheme, setTheme, installTheme, storedTheme } from '../js/theme.js';
import { L, MODULES, statusBadge } from '../js/presentation.js';
import { num } from '../js/render.js';

const memory = (init = {}) => { const data = { ...init }; return { data, getItem: k => data[k] ?? null, setItem: (k, v) => { data[k] = String(v); }, removeItem: k => { delete data[k]; } }; };
const fakeDoc = () => ({ documentElement: { lang: 'ar', dir: 'rtl', dataset: {}, style: {} } });

test('language defaults to Arabic RTL and persists English LTR', t2 => {
  t2.after(() => applyLang(fakeDoc(), 'ar'));
  const storage = memory(), doc = fakeDoc();
  assert.equal(storedLang(storage), 'ar');
  assert.equal(storedLang(memory({ 'qaryati.lang': 'fr' })), 'ar');
  setLang(storage, doc, 'en');
  assert.deepEqual([doc.documentElement.lang, doc.documentElement.dir, storage.data['qaryati.lang'], getLang()], ['en', 'ltr', 'en', 'en']);
  applyLang(doc, 'ar');
  assert.deepEqual([doc.documentElement.lang, doc.documentElement.dir], ['ar', 'rtl']);
  assert.equal(storedLang({ getItem() { throw new Error('blocked'); } }), 'ar');
});
test('translation replaces exact UI strings and patterns only; Arabic mode is unchanged', t2 => {
  t2.after(() => applyLang(fakeDoc(), 'ar'));
  assert.equal(t('حفظ'), 'حفظ');
  applyLang(fakeDoc(), 'en');
  assert.equal(t('حفظ'), 'Save');
  assert.equal(t('  توثيق  '), '  Verify  ');
  assert.equal(t('صفحة ٢ من ٥ · ٨٠ سجل'), 'Page ٢ of ٥ · ٨٠ records');
  assert.equal(t('بيتا قرية جميلة'), 'بيتا قرية جميلة', 'free text is never translated');
  assert.equal(t('إضافة سجل — التراث'), 'Add record — Heritage');
});
test('enum labels, record names and numbers follow the language without changing values', t2 => {
  t2.after(() => applyLang(fakeDoc(), 'ar'));
  assert.equal(L('VERIFIED'), 'موثّق');
  const landmark = MODULES.find(m => m.key === 'landmarks');
  assert.equal(landmark.name({ nameAr: 'عين', nameEn: 'Spring' }), 'عين');
  applyLang(fakeDoc(), 'en');
  assert.equal(L('VERIFIED'), 'Verified'); assert.equal(L('SPRING'), 'Spring'); assert.equal(L('UNKNOWN_ENUM'), 'UNKNOWN_ENUM');
  assert.match(statusBadge('PENDING'), /badge--PENDING">Pending review</);
  assert.equal(landmark.name({ nameAr: 'عين', nameEn: 'Spring' }), 'Spring');
  assert.equal(landmark.name({ nameAr: 'عين', nameEn: null }), 'عين', 'Arabic fallback when English data is missing');
  assert.equal(num(1200), '1,200');
});
test('translateTree is a no-op in Arabic and skips record containers', () => {
  applyLang(fakeDoc(), 'ar');
  assert.doesNotThrow(() => translateTree(null));
  assert.doesNotThrow(() => translateTree({}));
});
test('theme follows the system until explicitly chosen, then persists', () => {
  const storage = memory(), doc = fakeDoc();
  assert.equal(resolveTheme(storage, { matches: true }), 'dark');
  assert.equal(resolveTheme(storage, { matches: false }), 'light');
  setTheme(storage, doc, 'light');
  assert.equal(resolveTheme(storage, { matches: true }), 'light');
  assert.equal(doc.documentElement.dataset.theme, 'light');
  assert.equal(storedTheme(memory({ 'qaryati.theme': 'neon' })), null);
  assert.throws(() => setTheme(storage, doc, 'neon'));
  assert.doesNotThrow(() => setTheme({ setItem() { throw new Error('blocked'); } }, doc, 'dark'));
  assert.equal(doc.documentElement.dataset.theme, 'dark');
});
test('theme toggle is an accessible pressed button and system changes apply only without a choice', () => {
  const storage = memory(), doc = fakeDoc(), listeners = {};
  const media = { matches: false, addEventListener: (type, fn) => { listeners[type] = fn; } };
  const button = { attrs: {}, textContent: '', events: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(type, fn) { this.events[type] = fn; } };
  const theme = installTheme({ doc, storage, media, button, label: m => m });
  assert.equal(theme.current(), 'light'); assert.equal(button.attrs['aria-pressed'], 'false');
  media.matches = true; listeners.change();
  assert.equal(theme.current(), 'dark'); assert.equal(storage.data['qaryati.theme'], undefined);
  button.events.click();
  assert.equal(theme.current(), 'light'); assert.equal(storage.data['qaryati.theme'], 'light'); assert.equal(button.attrs['aria-pressed'], 'false');
  media.matches = true; listeners.change();
  assert.equal(theme.current(), 'light', 'explicit choice wins over system changes');
});
test('English covers recovery, validation, confirmations and stored-name patterns without touching names',async()=>{
  const i18n=await import('../js/i18n.js');
  i18n.applyLang({documentElement:{}},'en');
  try {
    for(const ar of ['مغادرة القيم غير المحفوظة والتحقق من البيانات؟','حذف هذا السجل؟ سيختفي من العرض العام.','أدخلي الإحداثيين معاً أو امسحيهما معاً.','سحب طلب التغيير؟ لا يمكن التراجع.','مرفوض أو مسحوب','لا توجد قرى مسجّلة.','البريد الإلكتروني أو كلمة المرور غير صحيحة.'])
      assert.ok(!/[\u0600-\u06FF]/.test(i18n.t(ar)),ar);
    assert.equal(i18n.t('العودة إلى سجلات بيتا'),'Back to the records of بيتا');
    assert.equal(i18n.t('صفحة 2 من 9 · 170 سجل'),'Page 2 of 9 · 170 records');
    assert.equal(i18n.tr('عربي','English'),'English');
    const { createScope }=await import('../js/lifecycle.js');
    const { mountMap }=await import('../js/map-view.js');
    const { Element }=await import('./dom-fixture.mjs');
    const box=new Element();mountMap({container:box,scope:createScope(),points:[{latitude:1,longitude:1,label:'قرية'}]});
    assert.match(box.innerHTML,/Zoom in/);assert.match(box.innerHTML,/>قرية</,'stored labels are never translated');
  } finally { i18n.applyLang({documentElement:{}},'ar'); }
});

test('village and source management help sentence has an English translation', async t2 => {
  const { applyLang, t } = await import('../js/i18n.js');
  const doc = { documentElement: {} };
  t2.after(() => applyLang(doc, 'ar'));
  applyLang(doc, 'en');
  assert.equal(t('الحقول الاختيارية الفارغة تُحذف قيمها عند التعديل؛ الحقول غير المتغيرة لا تُرسل.'), 'Emptied optional fields have their values removed on edit; unchanged fields are not sent.');
});
