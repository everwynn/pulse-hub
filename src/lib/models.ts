import type { ModelEntry, ModelFile } from '../types';
import { groupByMonth, orgOptions } from '../../scripts/lib/models.mjs';

/** 与 items.ts 同一套读取方式：构建期静态载入，缺失时给空结构，保证空仓库也能构建 */
const dataModules = import.meta.glob<unknown>('../../data/*.json', {
  eager: true,
  import: 'default',
});

const EMPTY: ModelFile = {
  checkedAt: '',
  windowFrom: '',
  windowTo: '',
  models: [],
};

export const modelsFile = (dataModules['../../data/models.json'] as ModelFile | undefined) ?? EMPTY;

/** 数据本身要求倒序，这里再排一次：顺序错了页面看不出来 */
export const models: ModelEntry[] = [...modelsFile.models].sort((a, b) =>
  b.releasedAt.localeCompare(a.releasedAt),
);

export const groups = groupByMonth(models);
export const orgs = orgOptions(models);
