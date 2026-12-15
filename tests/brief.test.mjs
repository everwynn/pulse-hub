import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import {
  beijingDateOf,
  buildBriefWeeks,
  groupByWeek,
  PER_SOURCE_LIMIT,
  pickWeekly,
  scoreItem,
  topicTagsOf,
  WEEKLY_LIMIT,
  weekEndOf,
  weekStartOf,
} from '../scripts/lib/brief.mjs';

function makeItem(overrides = {}) {
  return {
    id: 'item-x',
    sourceId: 'src-a',
    sourceName: 'Source A',
    channel: 'ai',
    title: '普通标题',
    summary: '',
    url: 'https://example.com/x',
    canonicalUrl: 'https://example.com/x',
    publishedAt: '2026-12-07T02:00:00.000Z', // 北京时间周一 10:00
    fetchedAt: '2026-12-07T03:00:00.000Z',
    tags: [],
    signals: {},
    lang: 'zh',
    weight: 70,
    ...overrides,
  };
}

test('beijingDateOf 按 UTC+8 换算日期', () => {
  assert.equal(beijingDateOf('2026-12-12T15:00:00.000Z'), '2026-12-12');
  assert.equal(beijingDateOf('2026-12-12T16:30:00.000Z'), '2026-12-13');
  assert.equal(beijingDateOf('not-a-date'), '');
});

test('weekStartOf 以周一为一周起点', () => {
  assert.equal(weekStartOf('2026-12-07'), '2026-12-07'); // 周一
  assert.equal(weekStartOf('2026-12-12'), '2026-12-07'); // 周六
  assert.equal(weekStartOf('2026-12-13'), '2026-12-07'); // 周日
  assert.equal(weekStartOf('2026-12-14'), '2026-12-14'); // 下周一
  assert.equal(weekStartOf('2026-01-01'), '2025-12-29'); // 跨年
  assert.equal(weekStartOf('2026/12/07'), '');
});

test('weekEndOf 返回周日的日期', () => {
  assert.equal(weekEndOf('2026-12-07'), '2026-12-13');
  assert.equal(weekEndOf('2025-12-29'), '2026-01-04');
});

test('groupByWeek 按周聚合、周倒序、周内按时间倒序', () => {
  const items = [
    makeItem({ id: 'a', publishedAt: '2026-12-09T02:00:00.000Z' }), // 周三
    makeItem({ id: 'b', publishedAt: '2026-12-07T02:00:00.000Z' }), // 周一
    makeItem({ id: 'c', publishedAt: '2026-12-01T02:00:00.000Z' }), // 上周二
  ];
  const groups = groupByWeek(items);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].week, '2026-12-07');
  assert.deepEqual(
    groups[0].items.map((item) => item.id),
    ['a', 'b'],
  );
  assert.equal(groups[1].week, '2026-11-30');
  assert.equal(groups[1].start, '2026-11-30');
  assert.equal(groups[1].end, '2026-12-06');
});

test('topicTagsOf 按标题与摘要命中主题', () => {
  const item = makeItem({ title: 'Anthropic 开源 Agent 框架', summary: '支持 RAG 与推理' });
  assert.deepEqual(topicTagsOf(item), ['Agent', 'RAG', '推理', '开源', '工具']);
  assert.deepEqual(topicTagsOf(makeItem({ title: '闲聊', summary: '' })), []);
});

test('scoreItem 计算权重、主题加分（封顶）与周内新鲜度', () => {
  const item = makeItem({
    weight: 95,
    title: '全新模型正式发布：开源 Agent 框架',
    publishedAt: '2026-12-13T02:00:00.000Z', // 北京时间周日 10:00
  });
  const result = scoreItem(item, '2026-12-07');
  assert.equal(result.weight, 95);
  assert.deepEqual(result.topics, ['模型发布', 'Agent', '开源', '工具']);
  assert.equal(result.topicBonus, 12); // 4 组 * 4 = 16，封顶 12
  assert.equal(result.freshness, 6); // 周日
  assert.equal(result.score, 95 + 12 + 6);
});

test('scoreItem 无关键词时只有权重与新鲜度', () => {
  const item = makeItem({
    weight: 70,
    title: '随便写写',
    summary: '',
    publishedAt: '2026-12-07T02:00:00.000Z',
  });
  const result = scoreItem(item, '2026-12-07');
  assert.equal(result.topicBonus, 0);
  assert.equal(result.freshness, 0);
  assert.equal(result.score, 70);
});

test('pickWeekly 取前 10 条并限制同源最多 3 条', () => {
  const items = [];
  for (let i = 0; i < 6; i += 1) {
    items.push(
      makeItem({
        id: `a-${i}`,
        sourceId: 'src-hot',
        url: `https://example.com/hot/${i}`,
        canonicalUrl: `https://example.com/hot/${i}`,
        weight: 95,
      }),
    );
  }
  for (let i = 0; i < 8; i += 1) {
    items.push(
      makeItem({
        id: `b-${i}`,
        sourceId: `src-b-${i}`,
        sourceName: `Source B${i}`,
        url: `https://example.com/b/${i}`,
        canonicalUrl: `https://example.com/b/${i}`,
        weight: 70 + i,
      }),
    );
  }
  const picked = pickWeekly(items, '2026-12-07');
  assert.equal(picked.length, WEEKLY_LIMIT);
  const hot = picked.filter((entry) => entry.item.sourceId === 'src-hot');
  assert.equal(hot.length, PER_SOURCE_LIMIT);
  for (let i = 1; i < picked.length; i += 1) {
    assert.ok(picked[i - 1].score >= picked[i].score, '得分应单调不升');
  }
  assert.deepEqual(
    picked.map((entry) => entry.rank),
    picked.map((_, i) => i + 1),
  );
});

test('pickWeekly 同分时新条目优先，并按 canonicalUrl 去重', () => {
  const sameScore = [
    makeItem({
      id: 'old',
      url: 'https://example.com/1',
      canonicalUrl: 'https://example.com/1',
      publishedAt: '2026-12-08T02:00:00.000Z',
    }),
    makeItem({
      id: 'new',
      url: 'https://example.com/2',
      canonicalUrl: 'https://example.com/2',
      publishedAt: '2026-12-08T06:00:00.000Z',
    }),
  ];
  const picked = pickWeekly(sameScore, '2026-12-07');
  assert.deepEqual(
    picked.map((entry) => entry.item.id),
    ['new', 'old'],
  );

  const dup = [
    makeItem({ id: 'low', canonicalUrl: 'https://example.com/dup', url: 'https://example.com/dup', weight: 60 }),
    makeItem({ id: 'high', canonicalUrl: 'https://example.com/dup', url: 'https://example.com/dup', weight: 90 }),
  ];
  const deduped = pickWeekly(dup, '2026-12-07');
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].item.id, 'high');
});

test('buildBriefWeeks 只收 AI 频道并按周倒序', () => {
  const items = [
    makeItem({ id: 'ai-1', channel: 'ai', publishedAt: '2026-12-08T02:00:00.000Z' }),
    makeItem({ id: 'tech-1', channel: 'tech', publishedAt: '2026-12-08T02:00:00.000Z' }),
    makeItem({ id: 'ai-2', channel: 'ai', publishedAt: '2026-12-01T02:00:00.000Z' }),
  ];
  const weeks = buildBriefWeeks(items);
  assert.equal(weeks.length, 2);
  assert.equal(weeks[0].week, '2026-12-07');
  assert.equal(weeks[0].total, 1);
  assert.deepEqual(
    weeks[0].picks.map((entry) => entry.item.id),
    ['ai-1'],
  );
  assert.equal(weeks[1].week, '2026-11-30');
  assert.equal(weeks.every((entry) => entry.picks.every((pick) => pick.item.channel === 'ai')), true);
  assert.equal(buildBriefWeeks([]).length, 0);
});

test('真实数据：每周精选条数、排序与来源上限符合规则', () => {
  const dir = new URL('../data/items/', import.meta.url);
  const files = readdirSync(dir).filter((name) => name.endsWith('.json'));
  const items = files.flatMap((name) => JSON.parse(readFileSync(new URL(name, dir), 'utf8')));
  const weeks = buildBriefWeeks(items);
  assert.ok(weeks.length >= 10, `应有至少 10 周，实际 ${weeks.length}`);
  for (const week of weeks) {
    assert.ok(week.picks.length > 0 && week.picks.length <= WEEKLY_LIMIT);
    const sources = new Map();
    for (let i = 0; i < week.picks.length; i += 1) {
      const pick = week.picks[i];
      assert.equal(pick.item.channel, 'ai');
      if (i > 0) assert.ok(week.picks[i - 1].score >= pick.score);
      const count = (sources.get(pick.item.sourceId) ?? 0) + 1;
      assert.ok(count <= PER_SOURCE_LIMIT, `${week.week} 同源超过上限`);
      sources.set(pick.item.sourceId, count);
    }
  }
});
