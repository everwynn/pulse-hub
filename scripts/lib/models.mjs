/**
 * 模型时间线：校验与分组。
 *
 * 只收“有出处的新模型”，note 必须能在 data/items 里找到依据；
 * 参数量、上下文、价格这类字段现有信源没有，不硬填，宁可缺。
 * 校验放在 scripts 下，测试可以直接 import，页面只负责渲染。
 */
export const OPENNESS = ['open-weights', 'closed', 'unknown'];
export const MODALITIES = ['text', 'image', 'audio', 'video', 'agent', 'embodied', '3d'];
export const SOURCE_TIERS = ['official', 'media'];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const isDate = (value) => typeof value === 'string' && DATE_RE.test(value);
const isText = (value) => typeof value === 'string' && value.trim().length > 0;

/**
 * 返回错误列表，空数组表示通过。
 * 排序错误也要拦：页面直接按数据顺序渲染，倒序错了没人会发现。
 */
export function validateModels(data, today = new Date().toISOString().slice(0, 10)) {
  const errors = [];
  if (!data || typeof data !== 'object') return ['模型数据不是对象'];

  if (!isDate(data.checkedAt)) errors.push('checkedAt 缺少合法日期（YYYY-MM-DD）');
  if (data.checkedAt && data.checkedAt > today) errors.push('checkedAt 晚于今天');
  if (data.windowFrom && !isDate(data.windowFrom)) errors.push('windowFrom 不是合法日期');
  if (data.windowTo && !isDate(data.windowTo)) errors.push('windowTo 不是合法日期');

  const models = Array.isArray(data.models) ? data.models : [];
  if (!models.length) errors.push('models 为空');

  const ids = new Set();
  let previousDate = null;

  for (const model of models) {
    const label = model?.id || model?.name || '未知条目';

    if (!isText(model?.id) || !ID_RE.test(model.id)) {
      errors.push(`${label} 的 id 不是合法 slug`);
    } else if (ids.has(model.id)) {
      errors.push(`id 重复：${model.id}`);
    } else {
      ids.add(model.id);
    }

    if (!isText(model?.name)) errors.push(`${label} 缺少 name`);
    if (!isText(model?.org)) errors.push(`${label} 缺少 org`);
    if (!isText(model?.note)) errors.push(`${label} 缺少 note`);

    if (!isDate(model?.releasedAt)) {
      errors.push(`${label} 的 releasedAt 不是合法日期`);
    } else {
      if (model.releasedAt > today) errors.push(`${label} 的发布日期晚于今天`);
      if (data.windowFrom && model.releasedAt < data.windowFrom) {
        errors.push(`${label} 早于收录窗口`);
      }
      if (previousDate && model.releasedAt > previousDate) {
        errors.push('模型需按发布日期倒序排列');
      }
      previousDate = model.releasedAt;
    }

    if (!OPENNESS.includes(model?.openness)) errors.push(`${label} 的 openness 不在枚举内`);
    if (!MODALITIES.includes(model?.modality)) errors.push(`${label} 的 modality 不在枚举内`);
    if (!SOURCE_TIERS.includes(model?.sourceTier)) errors.push(`${label} 的 sourceTier 不在枚举内`);

    if (!isText(model?.url) || !/^https?:\/\//.test(model.url)) {
      errors.push(`${label} 的 url 不是合法链接`);
    }
  }

  return errors;
}

/** 按月份分组，保留传入顺序（数据本身已按日期倒序） */
export function groupByMonth(models) {
  const groups = [];
  for (const model of models) {
    const key = model.releasedAt.slice(0, 7);
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      group = {
        key,
        label: `${key.slice(0, 4)} 年 ${Number(key.slice(5, 7))} 月`,
        models: [],
      };
      groups.push(group);
    }
    group.models.push(model);
  }
  return groups;
}

/** 筛选用的公司列表：按收录条数降序，同数按名称排 */
export function orgOptions(models) {
  const counts = new Map();
  for (const model of models) {
    counts.set(model.org, (counts.get(model.org) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh'))
    .map(([org, count]) => ({ org, count }));
}
