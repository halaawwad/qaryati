// k6 read scenario for GET /api/v1/villages/{idOrSlug}: a village by UUID, by slug, and ids and slugs that do not exist.
// Measures only: the thresholds below never fail, they exist so k6 reports numbers per request kind.
//
// Run it only against a local, isolated stack with RATE_LIMIT_ENABLED=false and the perf data loaded
// (npm run perf:data -- --count=20000 --seed=1; see k6/tools/README.md for the isolated stack). It only reads:
// nothing is written.
//
// setup() collects real ids and slugs through the list endpoint (those requests are tagged phase:setup and are not
// part of the numbers): 10 random pages of 100 villages, plus the oldest 100 villages, which are the real ones
// (the perf- villages are created later). The real villages have alternate names, population, nearby places and so
// on, so they are a heavier read than a synthetic one; about one request in ten for a village that exists is for one.
//
// Three kinds of request, by weight:
//   uuid       40 %   GET /villages/<uuid> of a village that exists: 200, and the answer is that village
//   slug       40 %   GET /villages/<slug> of a village that exists: 200, and the answer is that village
//   not_found  20 %   a UUID or a slug that no village has (half each): 404 NOT_FOUND on purpose. This is the correct
//                     answer, so it is declared an expected response and is not an error; any other status, or a 404
//                     for a village that exists, is an error.
//
// Env: BASE_URL (default http://localhost:3000), VUS (20), DURATION (60s),
//      RESULT_FILE (e.g. /scripts/results/<name>.json; a .txt summary is written next to it),
//      LABEL and DATASET (free text copied into the summary).

import http from 'k6/http';
import { check, fail } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';
const VUS = Number(__ENV.VUS || 20);
const DURATION = __ENV.DURATION || '60s';
const RESULT_FILE = __ENV.RESULT_FILE || '';
const LABEL = __ENV.LABEL || 'run';
const DATASET = __ENV.DATASET || 'not recorded';

const RANDOM_PAGES = 10;
const PAGE_SIZE = 100;
const MAX_PAGE = 200; // 20,000 synthetic villages / 100
const REAL_SHARE = 0.1;

// Request mix, by weight.
const KINDS = [
  ['uuid', 40],
  ['slug', 40],
  ['not_found', 20],
];
const TOTAL_WEIGHT = KINDS.reduce((sum, [, weight]) => sum + weight, 0);

const perKind = (metric, expression) =>
  Object.fromEntries(KINDS.map(([kind]) => [`${metric}{kind:${kind}}`, [expression]]));

export const options = {
  scenarios: {
    village_details: { executor: 'constant-vus', vus: VUS, duration: DURATION },
  },
  thresholds: {
    'http_req_duration{phase:measure}': ['max>=0'],
    'http_req_failed{phase:measure}': ['rate>=0'],
    'http_reqs{phase:measure}': ['count>=0'],
    ...perKind('http_req_duration', 'max>=0'),
    ...perKind('http_req_failed', 'rate>=0'),
    ...perKind('http_reqs', 'count>=0'),
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

function pick(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function listPage(query) {
  const res = http.get(`${BASE_URL}/api/v1/villages?${query}`, { tags: { phase: 'setup', name: 'setup list' } });
  if (res.status !== 200) fail(`setup: the village list answered ${res.status}`);
  return res.json().data.map((village) => ({ id: village.id, slug: village.slug }));
}

export function setup() {
  const synthetic = [];
  for (let i = 0; i < RANDOM_PAGES; i += 1) {
    const page = 1 + Math.floor(Math.random() * MAX_PAGE);
    synthetic.push(...listPage(`page=${page}&limit=${PAGE_SIZE}`));
  }
  // The real villages were created before the perf- ones, so the oldest come first.
  const oldest = listPage(`sort=createdAt&order=asc&page=1&limit=${PAGE_SIZE}`);
  const real = oldest.filter((village) => !village.slug.startsWith('perf-'));
  const perf = synthetic.filter((village) => village.slug.startsWith('perf-'));

  if (perf.length === 0) fail('setup: no perf- villages found; load them with npm run perf:data first');
  if (real.length === 0) fail('setup: no real villages found; run the seed (npm run db:seed) first');
  console.log(`setup: ${perf.length} synthetic and ${real.length} real villages to read`);

  return { perf, real };
}

function pickKind() {
  let roll = Math.random() * TOTAL_WEIGHT;
  for (const [kind, weight] of KINDS) {
    roll -= weight;
    if (roll < 0) return kind;
  }
  return KINDS[0][0];
}

// A well-formed UUID (version 4, variant 8) that no village has.
function randomUuid() {
  const hex = () => Math.floor(Math.random() * 16).toString(16);
  const part = (n) => Array.from({ length: n }, hex).join('');
  return `${part(8)}-${part(4)}-4${part(3)}-8${part(3)}-${part(12)}`;
}

function pickVillage(data) {
  return Math.random() < REAL_SHARE ? { village: pick(data.real), source: 'real' } : { village: pick(data.perf), source: 'synthetic' };
}

function isObject(value) {
  return typeof value === 'object' && value !== null;
}

// The fields every village answer has: the identity, the names, the verification state and the lists.
function hasBasicFields(village) {
  return (
    isObject(village) &&
    typeof village.id === 'string' &&
    typeof village.slug === 'string' &&
    typeof village.nameAr === 'string' &&
    typeof village.verificationStatus === 'string' &&
    typeof village.version === 'number' &&
    isObject(village.governorate) &&
    Array.isArray(village.names)
  );
}

function body(res) {
  try {
    return res.json();
  } catch {
    return null;
  }
}

export default function (data) {
  const kind = pickKind();

  if (kind === 'not_found') {
    const shape = Math.random() < 0.5 ? 'uuid' : 'slug';
    const key = shape === 'uuid' ? randomUuid() : `no-such-village-${Math.floor(Math.random() * 1e9)}`;
    const res = http.get(`${BASE_URL}/api/v1/villages/${key}`, {
      tags: { kind, shape, phase: 'measure', name: 'GET /villages/{idOrSlug} (not_found)' },
      responseCallback: http.expectedStatuses(404),
    });

    check(res, {
      'not found: status is 404': (r) => r.status === 404,
      'not found: error is NOT_FOUND with a request id': (r) => {
        const b = body(r);
        return b !== null && isObject(b.error) && b.error.code === 'NOT_FOUND' && typeof b.error.requestId === 'string';
      },
    });
    return;
  }

  const { village, source } = pickVillage(data);
  const key = kind === 'uuid' ? village.id : village.slug;
  const res = http.get(`${BASE_URL}/api/v1/villages/${key}`, {
    tags: { kind, source, phase: 'measure', name: `GET /villages/{idOrSlug} (${kind})` },
  });

  check(res, {
    'found: status is 200': (r) => r.status === 200,
    'found: the answer is the requested village': (r) => {
      const b = body(r);
      return b !== null && isObject(b.data) && b.data.id === village.id && b.data.slug === village.slug;
    },
    'found: the basic fields are there': (r) => {
      const b = body(r);
      return b !== null && hasBasicFields(b.data);
    },
  });
}

function ms(value) {
  return value === undefined ? '-' : `${value.toFixed(1)} ms`;
}

function percent(value) {
  return value === undefined ? '-' : `${(value * 100).toFixed(2)} %`;
}

export function handleSummary(data) {
  const values = (name) => data.metrics[name]?.values ?? {};
  const duration = values('http_req_duration{phase:measure}');
  const requests = values('http_reqs{phase:measure}');

  const rows = KINDS.map(([kind]) => {
    const d = values(`http_req_duration{kind:${kind}}`);
    const r = values(`http_reqs{kind:${kind}}`);
    const failed = values(`http_req_failed{kind:${kind}}`).rate;
    return [
      kind.padEnd(10),
      String(r.count ?? 0).padStart(8),
      (r.rate ?? 0).toFixed(1).padStart(8),
      ms(d.avg).padStart(10),
      ms(d.med).padStart(10),
      ms(d['p(95)']).padStart(10),
      ms(d['p(99)']).padStart(10),
      ms(d.max).padStart(10),
      percent(failed).padStart(8),
    ].join(' ');
  });

  const text = [
    `k6 village details: ${LABEL}`,
    `  target:   ${BASE_URL}/api/v1/villages/{idOrSlug}`,
    `  load:     ${VUS} VUs, ${DURATION} (constant-vus)`,
    `  dataset:  ${DATASET}`,
    '',
    'overall (the setup requests are not included)',
    `  requests:    ${requests.count ?? 0}`,
    `  throughput:  ${(requests.rate ?? 0).toFixed(2)} req/s`,
    `  avg:         ${ms(duration.avg)}`,
    `  p50:         ${ms(duration.med)}`,
    `  p95:         ${ms(duration['p(95)'])}`,
    `  p99:         ${ms(duration['p(99)'])}`,
    `  max:         ${ms(duration.max)}`,
    `  error rate:  ${percent(values('http_req_failed{phase:measure}').rate)} (an expected 404 is not an error)`,
    `  checks ok:   ${percent(values('checks').rate)}`,
    '',
    'per request kind (not_found answers 404 on purpose)',
    `  ${['kind'.padEnd(10), 'requests'.padStart(8), 'req/s'.padStart(8), 'avg'.padStart(10), 'p50'.padStart(10), 'p95'.padStart(10), 'p99'.padStart(10), 'max'.padStart(10), 'errors'.padStart(8)].join(' ')}`,
    ...rows.map((row) => `  ${row}`),
    '',
  ].join('\n');

  const outputs = { stdout: text };
  if (RESULT_FILE) {
    outputs[RESULT_FILE] = JSON.stringify(data, null, 2);
    outputs[RESULT_FILE.replace(/\.json$/, '.txt')] = text;
  }
  return outputs;
}
