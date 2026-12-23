import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Parse the data without executing the script or requiring a browser.
const source = readFileSync(new URL('../data/timeline.js', import.meta.url), 'utf8');
const data = JSON.parse(source.slice(source.indexOf('{'), source.lastIndexOf('}') + 1));
const { events, groups, periods, paths, refs, qrefs } = data;
const keys = new Set(events.map((e) => e.k));
const questions = new Set();
const byKey = (key) => assert(keys.has(key), 'Missing event ' + key);
const checkLink = (link) => assert.equal(new URL(link).protocol, 'https:', link);
assert.equal(keys.size, events.length, 'Duplicate event ID');
for (const link of [...Object.values(refs), ...Object.values(qrefs)]) checkLink(link);
for (const e of events) {
  assert.match(e.k, /^[a-z0-9]+$/i);
  assert(e.n && e.full && e.body && e.tip, e.k);
  assert.equal(groups[e.g].p, e.p, e.n);
  assert(periods[e.p], e.n);
  checkLink(e.link);
  if (e.further) assert(refs[e.further], e.further);
  if (e.forecast) {
    e.forecast.chain.forEach(byKey);
    assert(refs[e.forecast.ref], e.forecast.ref);
  }
  for (const [year, number, type, relation, note, title] of e.exam) {
    const id = year + '-' + number;
    assert(!questions.has(id), 'Duplicate question ' + id);
    assert(year >= 2009 && year <= 2026 && type && relation && note && title, id);
    questions.add(id);
  }
}
for (const [name, , ids] of paths) {
  assert(ids.length > 1, name);
  ids.forEach(byKey);
}
const counts = {
  events: events.length,
  points: events.reduce((sum, e) => sum + e.blocks.length, 0),
  questions: questions.size,
  topics: paths.length,
  exercises: events.filter((e) => e.forecast).length,
  keyEvents: events.filter((e) => e.blocks.length > 0).length,
};
assert.deepEqual(counts, {
  events: 164,
  points: 295,
  questions: 251,
  topics: 24,
  exercises: 16,
  keyEvents: 60,
});
console.log('Timeline data OK', counts);
