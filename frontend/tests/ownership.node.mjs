import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as flush } from 'node:timers/promises';
import { createApi, isPersonalPath, isProtectedRead, tokenExpiresSoon } from '../js/api.js';
import { createMyRecordsPages, myRecordsPath } from '../js/my-records-pages.js';
import { createScope, parseRoute } from '../js/lifecycle.js';
import { ApiError } from '../js/errors.js';
import { domFixture } from './dom-fixture.mjs';

const VID = '00000000-0000-4000-8000-0000000000aa', RID = '00000000-0000-4000-8000-0000000000bb';
const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const jwt = exp => `${b64({ alg: 'HS256' })}.${b64({ sub: 'u', exp })}.sig`;
const fresh = () => jwt(Math.floor(Date.now() / 1000) + 600);
const stale = () => jwt(Math.floor(Date.now() / 1000) + 5);

function harness(initial, { refresh } = {}) {
  let state = initial; const sent = []; let refreshes = 0;
  const session = {
    current: () => state,
    set: next => { state = next; },
    async refresh(before) { refreshes++; if (refresh) state = await refresh(before); },
  };
  const api = createApi(async (path, options) => { sent.push({ path, token: options.token }); return { data: [] }; }, session);
  return { api, session, sent, refreshes: () => refreshes };
}

test('personal paths are the public reads that carry isOwn, and only those', () => {
  for (const p of ['/villages', '/villages?createdByMe=true', '/sources?page=2', `/villages/beita`, `/villages/${VID}/landmarks?limit=1`,
    `/villages/${VID}/population-records`, `/events/${RID}`, `/population-records/${RID}`, `/sources/${RID}`]) assert.equal(isPersonalPath(p), true, p);
  for (const p of ['/governorates', `/villages/${VID}/coverage`, `/villages/${VID}/nearby`, '/auth/me', '/change-requests', `/villages/${VID}/names/${RID}`]) assert.equal(isPersonalPath(p), false, p);
});

test('a signed-in ready session sends its token on personal reads; guests and non-personal reads send none', async () => {
  const token = fresh();
  const h = harness({ id: 's1', accessToken: token, phase: 'ready' });
  await h.api(`/villages/${VID}/landmarks`); await h.api('/governorates'); await h.api('/villages', { personal: false });
  assert.deepEqual(h.sent.map(s => s.token), [token, undefined, undefined]);
  const guest = harness(null);
  await guest.api('/villages'); await guest.api(`/events/${RID}`);
  assert.ok(guest.sent.every(s => s.token === undefined));
});

test('an expiring token is refreshed first; a failed refresh reads anonymously (ownership absent, UI fails closed)', async () => {
  const next = fresh();
  const ok = harness({ id: 's1', accessToken: stale(), phase: 'ready' }, { refresh: async () => ({ id: 's1', accessToken: next, phase: 'ready' }) });
  await ok.api('/sources');
  assert.equal(ok.refreshes(), 1); assert.equal(ok.sent[0].token, next);
  const failed = harness({ id: 's1', accessToken: stale(), phase: 'ready' }, { refresh: async () => { throw new ApiError(401); } });
  await failed.api('/sources');
  // A rejected refresh leaves the old session in place; its token is sent and the server alone decides (expired = anonymous).
  assert.equal(failed.sent[0].token, failed.session.current().accessToken);
  const uncertain = harness({ id: 's1', accessToken: stale(), phase: 'ready' }, { refresh: async () => { const e = new ApiError(0, 'REFRESH_UNCERTAIN'); throw e; } });
  uncertain.session.refresh = async () => { uncertain.session.set({ id: 's1', accessToken: stale(), phase: 'uncertain' }); throw new ApiError(0, 'REFRESH_UNCERTAIN'); };
  await uncertain.api('/sources');
  assert.equal(uncertain.sent[0].token, undefined, 'an uncertain session never sends a token on optional reads');
});

test('refreshing or uncertain sessions never attach a token to optional reads', async () => {
  for (const phase of ['refreshing', 'uncertain']) {
    const h = harness({ id: 's1', accessToken: fresh(), phase });
    await h.api('/villages');
    assert.equal(h.sent[0].token, undefined, phase); assert.equal(h.refreshes(), 0);
  }
});

test('logout and account switch: the next read carries no token, or only the new account\'s token', async () => {
  const first = fresh(), second = jwt(Math.floor(Date.now() / 1000) + 900);
  const h = harness({ id: 'alice', accessToken: first, phase: 'ready' });
  await h.api('/villages');
  h.session.set(null); await h.api('/villages');
  h.session.set({ id: 'bob', accessToken: second, phase: 'ready' }); await h.api('/villages');
  assert.deepEqual(h.sent.map(s => s.token), [first, undefined, second]);
});

test('tokenExpiresSoon treats unreadable or exp-less tokens as expiring (refresh first, never trust)', () => {
  assert.equal(tokenExpiresSoon(fresh()), false);
  assert.equal(tokenExpiresSoon(stale()), true);
  assert.equal(tokenExpiresSoon('garbage'), true);
  assert.equal(tokenExpiresSoon(`${b64({})}.${b64({ sub: 'u' })}.x`), true);
});

test('my-records route and list paths: createdByMe=true only, never a creator id; population keeps includeAll', () => {
  assert.equal(parseRoute('#/my-records').page, 'my-records');
  assert.equal(parseRoute('#/my-records?status=PENDING&village=beita').params.get('village'), 'beita');
  assert.equal(myRecordsPath('villages'), '/villages?createdByMe=true');
  assert.equal(myRecordsPath('sources', { status: 'PENDING' }), '/sources?createdByMe=true&verificationStatus=PENDING');
  assert.equal(myRecordsPath('landmarks', { villageId: VID }), `/villages/${VID}/landmarks?createdByMe=true`);
  assert.equal(myRecordsPath('population', { villageId: VID }), `/villages/${VID}/population-records?createdByMe=true&includeAll=true`);
});

function pageFixture(t, { role = 'EDITOR', token = 'synthetic', names = [], rows = {}, request } = {}) {
  const dom = domFixture(), calls = [], scope = createScope();
  const session = { user: () => role ? { id: 'u', role } : null, current: () => token ? { id: 's', accessToken: token } : null };
  const pages = createMyRecordsPages({ root: dom.root, scope, session, request: async (path, options = {}) => {
    calls.push({ path, ...options });
    if (request) { const r = await request(path, options); if (r !== undefined) return r; }
    if (path === '/villages/beita') return { data: { id: VID, slug: 'beita', nameAr: 'بيتا', names } };
    const key = Object.keys(rows).find(k => path.includes(k === 'villages' ? '/villages?' : `/${k}`));
    const data = key ? rows[key] : [];
    return { data, meta: { page: 1, totalPages: data.length ? 1 : 0, total: data.length, hasNextPage: false, hasPrevPage: false } };
  } });
  t.after(() => { scope.dispose(); dom.restore(); });
  return { ...dom, pages, calls, html: () => [dom.root.innerHTML, ...[...dom.nodes.values()].map(n => n.innerHTML)].join(' ') };
}

test('guests, readers and signed-out sessions get a sign-in prompt and send nothing', async t => {
  for (const options of [{ role: null, token: null }, { role: 'EDITOR', token: null }]) {
    const f = pageFixture(t, options); await f.pages.myRecords();
    assert.match(f.root.innerHTML, /#\/login/); assert.equal(f.calls.length, 0);
  }
});

test('editor lists own villages and sources with strict auth; edit links only for own pending records', async t => {
  const f = pageFixture(t, { rows: {
    // Village list items carry no version (VillageListItem), exactly as the API returns them.
    villages: [{ id: VID, slug: 'mine', nameAr: 'قريتي', verificationStatus: 'PENDING', isOwn: true },
      { id: RID, slug: 'done', nameAr: 'موثّقة', verificationStatus: 'VERIFIED', isOwn: true }],
    sources: [{ id: RID, title: 'Rejected', verificationStatus: 'REJECTED', version: 3, isOwn: true }] } });
  await f.pages.myRecords(); await flush();
  const reads = f.calls.filter(c => !c.method);
  assert.ok(reads.length >= 2 && reads.every(c => c.auth === true && c.path.includes('createdByMe=true')));
  assert.ok(!f.calls.some(c => /createdById|creator/.test(c.path)));
  const html = f.html();
  assert.match(html, /#\/village\/mine\/edit/); assert.doesNotMatch(html, /#\/village\/done\/edit/); assert.doesNotMatch(html, /#\/source\/[^"]+\/edit/);
});

test('village section: own names from the detail (isOwn), content and population via createdByMe; missing isOwn fails closed', async t => {
  const name = (id, isOwn, status = 'PENDING') => ({ id, name: `N-${id}`, nameType: 'ALT_SPELLING', verificationStatus: status, version: 2, ...(isOwn === undefined ? {} : { isOwn }) });
  const f = pageFixture(t, { names: [name('a', true), name('b', false)], rows: { landmarks: [{ id: RID, nameAr: 'معلمي', verificationStatus: 'PENDING', version: 4, isOwn: true }] } });
  await f.pages.myRecords(new URLSearchParams('village=beita')); await flush(); await flush();
  const html = f.html();
  assert.match(html, /N-a/); assert.doesNotMatch(html, /N-b/);
  assert.match(html, /#\/village\/beita\/content\/landmarks\/[^"]+\/edit/);
  const paths = f.calls.map(c => c.path);
  for (const k of ['events', 'landmarks', 'heritage', 'economy', 'facilities']) assert.ok(paths.includes(`/villages/${VID}/${k}?createdByMe=true&page=1&limit=20`), k);
  assert.ok(paths.includes(`/villages/${VID}/population-records?createdByMe=true&includeAll=true&page=1&limit=20`));
  assert.ok(f.calls.every(c => c.auth === true));
  const g = pageFixture(t, { names: [name('c')] });
  await g.pages.myRecords(new URLSearchParams('village=beita')); await flush();
  assert.match(g.html(), /تعذّر تأكيد ملكية الأسماء/);
});

test('a 401 on createdByMe shows an error instead of falling back to public results', async t => {
  const f = pageFixture(t, { request: async path => { if (path.includes('createdByMe')) throw new ApiError(401); } });
  await f.pages.myRecords(); await flush();
  assert.ok(!f.calls.some(c => !c.path.includes('createdByMe')));
  assert.doesNotMatch(f.html(), /class="item"/);
});

test('protected reads (change requests, users, geo candidates) send the token; public reads stay anonymous unless personal', async () => {
  const token = fresh();
  const h = harness({ id: 's1', accessToken: token, phase: 'ready' });
  for (const p of ['/change-requests?status=PENDING', `/change-requests/${RID}`, '/users?page=1', `/users/${RID}`, `/villages/${VID}/geo-candidates`]) {
    assert.equal(isProtectedRead(p), true, p); await h.api(p);
  }
  assert.ok(h.sent.every(s => s.token === token));
  for (const p of ['/governorates', `/villages/${VID}/coverage`, '/change-requestsX', `/villages/${VID}/geo-enrichment`]) assert.equal(isProtectedRead(p), false, p);
  const guest = harness(null);
  await assert.rejects(guest.api(`/change-requests/${RID}`), { status: 401 });
  assert.equal(guest.sent.length, 0, 'no request is sent without a session');
});

test('a protected read rejected with 401 is retried once after refresh, never across an account switch', async () => {
  const first = fresh(), second = fresh() + 'x';
  let calls = 0; const sent = [];
  let state = { id: 's1', accessToken: first, phase: 'ready' };
  const session = { current: () => state, async refresh() { state = { id: 's1', accessToken: second, phase: 'ready' }; } };
  const api = createApi(async (path, o) => { sent.push(o.token); if (calls++ === 0) throw new ApiError(401); return { data: {} }; }, session);
  await api(`/change-requests/${RID}`);
  assert.deepEqual(sent, [first, second]);
  const switched = { current: () => state, async refresh() { state = { id: 'other', accessToken: 't', phase: 'ready' }; } };
  const api2 = createApi(async () => { throw new ApiError(401); }, switched);
  state = { id: 's1', accessToken: first, phase: 'ready' };
  await assert.rejects(api2('/users'), { code: 'SESSION_CHANGED' });
});
