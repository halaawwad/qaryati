// k6 read scenario for GET /api/v1/villages/{idOrSlug}: a village by id, by slug, and ids and slugs that do not exist.
// Measures only: the thresholds below never fail, they exist so k6 reports numbers per request kind.
//
// Run it only against a local stack with RATE_LIMIT_ENABLED=false and the perf data loaded
// (npm run perf:data -- --count=20000 --seed=1). It only reads: nothing is written and nothing needs cleaning up
// afterwards besides the perf data itself (npm run perf:clean).
//
// setup() collects real ids and slugs through the list endpoint (those requests are tagged phase:setup and are not
// part of the numbers): 10 random pages of 100 villages, plus the oldest 100 villages, which are the real ones
// (the perf- villages are created later). The real villages have alternate names, population, nearby places and so
// on, so they are a heavier read than a synthetic one and are measured as their own kind.
//
// A 404 on purpose is the correct answer for the not_found kinds, so it is declared an expected response and does
// not count as an error; any other status, or a 404 for a village that exists, is an error.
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

// Request mix, by weight. `expected` is the status the kind must answer with.
const KINDS = [
  ['by_id', 35, 200],
  ['by_slug', 35, 200],
  ['real_by_id', 5, 200],
  ['real_by_slug', 5, 200],
  ['not_found_id', 10, 404],
  ['not_found_slug', 10, 404],
];
const TOTAL_WEIGHT = KINDS.reduce((sum, [, weight]) => sum + weight, 0);
const EXPECTED = Object.fromEntries(KINDS.map(([kind, , status]) => [kind, status]));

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
  if (real.length === 0) fail('setup: no real villages found');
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

function pathFor(kind, data) {
  switch (kind) {
    case 'by_id':
      return pick(data.perf).id;
    case 'by_slug':
      return pick(data.perf).slug;
    case 'real_by_id':
      return pick(data.real).id;
    case 'real_by_slug':
      return pick(data.real).slug;
    case 'not_found_id':
      return randomUuid();
    default:
      return `no-such-village-${Math.floor(Math.random() * 1e9)}`;
  }
}

export default function (data) {
  const kind = pickKind();
  const status = EXPECTED[kind];
  const res = http.get(`${BASE_URL}/api/v1/villages/${pathFor(kind, data)}`, {
    tags: { kind, phase: 'measure', name: `GET /villages/{idOrSlug} (${kind})` },
    responseCallback: http.expectedStatuses(status),
  });

  check(res, {
    'status is the expected one': (r) => r.status === status,
    'body is right for the status': (r) => {
      try {
        const body = r.json();
        return status === 200 ? typeof body.data === 'object' && typeof body.data.id === 'string' : body.error?.code === 'NOT_FOUND';
      } catch {
        return false;
      }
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
    const n = values(`http_reqs{kind:${kind}}`).count ?? 0;
    const failed = values(`http_req_failed{kind:${kind}}`).rate;
    return `  ${kind.padEnd(20)} ${String(n).padStart(7)} ${ms(d.avg).padStart(11)} ${ms(d['p(95)']).padStart(11)} ${ms(d.max).padStart(11)} ${percent(failed).padStart(9)}`;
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
    'per request kind (the not_found kinds answer 404 on purpose)',
    `  ${'kind'.padEnd(20)} ${'requests'.padStart(7)} ${'avg'.padStart(11)} ${'p95'.padStart(11)} ${'max'.padStart(11)} ${'errors'.padStart(9)}`,
    ...rows,
    '',
  ].join('\n');

  const outputs = { stdout: text };
  if (RESULT_FILE) {
    outputs[RESULT_FILE] = JSON.stringify(data, null, 2);
    outputs[RESULT_FILE.replace(/\.json$/, '.txt')] = text;
  }
  return outputs;
}
