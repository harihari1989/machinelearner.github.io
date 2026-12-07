const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const math = require('../inference-engineering.js');

const memoryExample = { parameters: 8, weightBits: 16, layers: 32, heads: 8, dimension: 128, tokens: 4096, sequences: 16, kvBits: 16, reserve: 4, capacity: 48 };
const specExample = { acceptance: 0.8, drafts: 4, baseline: 30, draftTime: 2, verifyTime: 40 };
test('one-token output has no decode gaps and TTFT includes the first token', () => {
    const result = math.latency({ network: 100, queue: 200, prefill: 300, tokens: 1, itl: 20 });
    assert.equal(result.ttft, 600);
    assert.equal(result.total, 600);
    assert.equal(result.decode, 0);
    assert.equal(result.tps, 50);
    assert.equal(math.latency({ network: 100, queue: 200, prefill: 300, tokens: 200, itl: 20 }).total, 4580);
});
test('KV example uses KV heads, two cached tensors, and binary GiB', () => {
    const result = math.memory(memoryExample);
    assert.equal(result.kv, 8);
    assert.equal(result.weights, 16e9 / 2 ** 30);
    assert.equal(result.total, result.weights + 12);
});
test('concurrency and context scale KV without duplicating shared model weights', () => {
    const original = math.memory(memoryExample);
    for (const key of ['tokens', 'sequences', 'heads']) {
        const doubled = math.memory({ ...memoryExample, [key]: memoryExample[key] * 2 });
        assert.equal(doubled.kv, original.kv * 2);
        assert.equal(doubled.weights, original.weights);
    }
});
test('weight and KV quantization affect their own allocations; overflow stays visible', () => {
    const original = math.memory(memoryExample);
    assert.equal(math.memory({ ...memoryExample, weightBits: 4 }).weights, original.weights / 4);
    assert.equal(math.memory({ ...memoryExample, kvBits: 8 }).kv, original.kv / 2);
    assert.ok(math.memory({ ...memoryExample, capacity: 24 }).remaining < 0);
});
test('roofline respects both ceilings and compute cannot fix a bandwidth limit', () => {
    const result = math.roofline({ compute: 600, bandwidth: 3, intensity: 20 });
    assert.equal(result.ridge, 200);
    assert.equal(result.attainable, 60);
    assert.equal(result.bound, 'Memory bandwidth');
    assert.equal(math.roofline({ compute: 1200, bandwidth: 3, intensity: 20 }).attainable, 60);
    assert.equal(math.roofline({ compute: 600, bandwidth: 3, intensity: 400 }).attainable, 600);
});
test('speculation handles zero, full, and partial acceptance including the bonus token', () => {
    assert.equal(math.speculation({ ...specExample, acceptance: 0 }).committed, 1);
    assert.equal(math.speculation({ ...specExample, acceptance: 1 }).committed, 5);
    const result = math.speculation(specExample);
    assert.ok(Math.abs(result.committed - 3.3616) < 1e-10);
    assert.ok(Math.abs(result.speedup - 2.101) < 1e-10);
    assert.ok(math.speculation({ ...specExample, acceptance: 0 }).speedup < 1);
});
test('course targets are unique and navigation initializes lessons before search indexing', () => {
    const context = { window: {} };
    runInNewContext(readFileSync(require.resolve('../inference-engineering-content.js'), 'utf8'), context);
    const sections = context.window.InferenceCourse;
    const ids = sections.flatMap(s => [s.id, ...s.lessons.map(l => l.id)]);
    assert.equal(ids.length, new Set(ids).size);
    assert.equal(sections.flatMap(s => s.lessons).length, 28);
    const html = readFileSync(require.resolve('../index.html'), 'utf8');
    const generatedIds = sections.flatMap(s => [s.id, `${s.id}-title`, ...s.lessons.flatMap(l => [l.id, `${l.id}-title`])]);
    const staticIds = [...html.matchAll(/id="([^"]+)"/g)].map(match => match[1]);
    for (const id of generatedIds) assert.ok(!staticIds.includes(id), `Generated ID collides with static HTML: ${id}`);
    assert.ok(html.indexOf('src="inference-engineering-content.js') < html.indexOf('src="inference-engineering.js'));
    assert.ok(html.indexOf('src="inference-engineering.js') < html.indexOf('src="learning-studio.js'));
    assert.ok(readFileSync(require.resolve('../learning-studio.js'), 'utf8').includes("'transformer-map','inference-roadmap'"));
});
