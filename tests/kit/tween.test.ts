import assert from 'node:assert/strict';
import {test} from 'node:test';
import {TWEEN_MS, createTween, ease, withReducedMotion} from '../../src/kit/text.js';

test('ease: endpoints, monotone, ease-out, clamped, non-finite', () => {
	assert.equal(ease(0), 0);
	assert.equal(ease(1), 1);
	assert.ok(ease(0.5) > 0.5);
	let last = -1;
	for (let i = 0; i <= 20; i++) {
		const v = ease(i / 20);
		assert.ok(v >= last);
		last = v;
	}
	assert.equal(ease(-3), 0);
	assert.equal(ease(7), 1);
	assert.equal(ease(Number.NaN), 1);
});

test('a new tween is settled at its initial value', () => {
	const t = createTween(0.4, {reduced: () => false});
	assert.equal(t.value(123), 0.4);
	assert.ok(t.settled(123));
});

test('retarget moves over the duration, ends exactly on the target, then settles', () => {
	const t = createTween(0, {reduced: () => false});
	t.retarget(1, 1000);
	assert.equal(t.value(1000), 0);
	assert.ok(!t.settled(1000));
	const mid = t.value(1000 + TWEEN_MS / 2);
	assert.ok(mid > 0.5 && mid < 1);
	assert.ok(!t.settled(1000 + TWEEN_MS - 1));
	assert.equal(t.value(1000 + TWEEN_MS), 1);
	assert.ok(t.settled(1000 + TWEEN_MS));
});

test('a mid-way retarget starts from the shown value', () => {
	const t = createTween(0, {reduced: () => false});
	t.retarget(1, 0);
	const shown = t.value(100);
	t.retarget(0.5, 100);
	assert.equal(t.value(100), shown);
	assert.equal(t.value(100 + TWEEN_MS), 0.5);
});

test('the same target is a no-op', () => {
	const t = createTween(0, {reduced: () => false});
	t.retarget(1, 0);
	t.retarget(1, 200);
	assert.equal(t.value(TWEEN_MS), 1);
});

test('reduced motion and a zero duration snap', () => {
	const r = createTween(0, {reduced: () => true});
	r.retarget(1, 0);
	assert.equal(r.value(0), 1);
	assert.ok(r.settled(0));
	withReducedMotion(true, () => {
		const d = createTween(0);
		d.retarget(1, 0);
		assert.equal(d.value(0), 1);
	});
	const z = createTween(0, {durationMs: 0, reduced: () => false});
	z.retarget(1, 0);
	assert.equal(z.value(0), 1);
});
