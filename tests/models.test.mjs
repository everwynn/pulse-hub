import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { groupByMonth, orgOptions, validateModels } from '../scripts/lib/models.mjs';

const fixture = {
  checkedAt: '2026-12-12',
  windowFrom: '2026-10-01',
  windowTo: '2026-11-21',
  models: [
    {
      id: 'demo-b',
      name: 'Demo B',
      org: 'Demo Org',
      releasedAt: '2026-11-18',
      openness: 'closed',
      modality: 'text',
      note: '演示条目 B。',
      url: 'https://example.com/b',
      sourceTier: 'official',
    },
    {
      id: 'demo-a',
      name: 'Demo A',
      org: 'Demo Org',
      releasedAt: '2026-10-26',
      openness: 'open-weights',
      modality: 'image',
      note: '演示条目 A。',
      url: 'https://example.com/a',
      sourceTier: 'media',
    },
  ],
};

const real = JSON.parse(readFileSync(new URL('../data/models.json', import.meta.url), 'utf8'));

test('合法数据通过校验', () => {
  assert.deepEqual(validateModels(fixture), []);
});

test('空列表、非法日期与缺字段被报出', () => {
  const empty = structuredClone(fixture);
  empty.models = [];
  assert.ok(validateModels(empty).some((error) => error.includes('models 为空')));

  const broken = structuredClone(fixture);
  broken.checkedAt = '2026/12/12';
  broken.models[0].releasedAt = '11-18';
  broken.models[1].org = ' ';
  broken.models[1].note = '';
  const errors = validateModels(broken);
  assert.ok(errors.some((error) => error.includes('checkedAt')));
  assert.ok(errors.some((error) => error.includes('releasedAt')));
  assert.ok(errors.some((error) => error.includes('缺少 org')));
  assert.ok(errors.some((error) => error.includes('缺少 note')));
});

test('id 重复、枚举越界、链接非法被报出', () => {
  const broken = structuredClone(fixture);
  broken.models[1].id = broken.models[0].id;
  broken.models[1].openness = 'open';
  broken.models[1].modality = 'robot';
  broken.models[1].sourceTier = 'blog';
  broken.models[1].url = '/relative/path';
  const errors = validateModels(broken);
  assert.ok(errors.some((error) => error.includes('id 重复')));
  assert.ok(errors.some((error) => error.includes('openness')));
  assert.ok(errors.some((error) => error.includes('modality')));
  assert.ok(errors.some((error) => error.includes('sourceTier')));
  assert.ok(errors.some((error) => error.includes('url')));
});

test('未按日期倒序、日期晚于今天、早于窗口被报出', () => {
  const broken = structuredClone(fixture);
  broken.models[0].releasedAt = '2026-10-01';
  broken.models[1].releasedAt = '2026-11-18';
  const errors = validateModels(broken);
  assert.ok(errors.some((error) => error.includes('倒序')));

  const late = structuredClone(fixture);
  late.models[0].releasedAt = '2027-01-01';
  assert.ok(validateModels(late).some((error) => error.includes('晚于今天')));

  const early = structuredClone(fixture);
  early.models[1].releasedAt = '2026-09-30';
  assert.ok(validateModels(early).some((error) => error.includes('早于收录窗口')));
});

test('groupByMonth 按月份切分并保留倒序', () => {
  const groups = groupByMonth(fixture.models);
  assert.deepEqual(groups.map((group) => group.key), ['2026-11', '2026-10']);
  assert.equal(groups[0].label, '2026 年 11 月');
  assert.equal(groups[0].models.length, 1);
  assert.equal(groups[1].models[0].id, 'demo-a');
});

test('orgOptions 按条数降序', () => {
  const options = orgOptions([
    ...fixture.models,
    { ...fixture.models[0], id: 'demo-c' },
  ]);
  assert.equal(options[0].org, 'Demo Org');
  assert.equal(options[0].count, 3);
});

test('真实数据通过校验且覆盖足够', () => {
  assert.deepEqual(validateModels(real), []);
  assert.ok(real.models.length >= 15, `模型条数不足：${real.models.length}`);
  assert.ok(orgOptions(real.models).length >= 8, '公司数量不足');
  assert.ok(real.models.every((model) => /^https?:\/\//.test(model.url)));
});
