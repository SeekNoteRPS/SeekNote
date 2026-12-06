// Run with: node --test src/lib/suggestions.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractCandidates, pickSuggestions, similarity } from '../src/lib/suggestions.js';

test('extracts markdown headings (levels 1–3) and strips inline markup', () => {
  const text = '# 计算属性\n正文\n## `watch` 侦听器\n#### 太深的标题\n### [生命周期](https://x)';
  assert.deepEqual(extractCandidates(text, 'vue.md'), ['计算属性', 'watch 侦听器', '生命周期']);
});

test('falls back to a short first line, then to the file name', () => {
  assert.deepEqual(extractCandidates('会议纪要：Q3 规划\n细节……', 'a.txt'), ['会议纪要：Q3 规划']);
  const long = 'x'.repeat(60);
  assert.deepEqual(extractCandidates(long, '03-reading_list.txt'), ['reading list']);
});

test('near-duplicate threshold (0.55): small rewordings dropped, distinct short titles kept', () => {
  assert.ok(similarity('计算属性的缓存', '计算属性缓存') >= 0.55); // 0.57
  assert.ok(similarity('New A', 'New B') < 0.55); // 0.50
  assert.ok(similarity('组件通信', '自定义指令') < 0.55);
});

test('history comes first, near-duplicates are skipped', () => {
  const result = pickSuggestions({
    history: ['组件之间怎么传值', '组件之间怎么传值？', '自定义指令'],
    documents: [{ id: 'a', addedAt: 1, candidates: ['自定义指令', '插槽'] }],
  });
  assert.deepEqual(result.map((item) => item.text), ['组件之间怎么传值', '自定义指令', '插槽']);
  assert.deepEqual(result.map((item) => item.source), ['history', 'history', 'document']);
});

test('documents are interleaved newest first so one file cannot fill the row', () => {
  const result = pickSuggestions({
    documents: [
      { id: 'old', addedAt: 1, candidates: ['Old A', 'Old B', 'Old C'] },
      { id: 'new', addedAt: 2, candidates: ['New A', 'New B'] },
    ],
  });
  assert.deepEqual(result.map((item) => item.text), ['New A', 'Old A', 'New B']);
});

test('returns nothing when there is no user material', () => {
  assert.deepEqual(pickSuggestions({}), []);
  assert.ok(similarity('Computed', 'computed!') === 1);
});

test('refresh rounds show other headings, without recent searches', async () => {
  const { candidateCount } = await import('../src/lib/suggestions.js');
  const documents = [{ id: 'a', addedAt: 2, candidates: ['岭回归代码实现', '前向逐步回归概述', '预测乐高玩具价格', '鲍鱼年龄预测'] }];
  const first = pickSuggestions({ documents, history: ['上次的问题'] });
  const next = pickSuggestions({ documents, history: ['上次的问题'], round: 1 });
  assert.equal(first[0].text, '上次的问题');
  assert.ok(next.every((item) => item.source === 'document'));
  assert.notDeepEqual(next.map((i) => i.text), first.filter((i) => i.source === 'document').map((i) => i.text));
  assert.equal(candidateCount(documents), 4);
});
