/**
 * 每周 AI 精选：周计算、打分与选集。
 *
 * 纯函数模块：不读文件、不依赖宿主时区，页面构建期传入 items，
 * 测试可以直接 import（与 models.mjs 同一做法）。
 *
 * 规则（公开在 /brief 页面上）：
 *   得分 = 源权重 + 主题关键词 + 周内新鲜度
 *   - 源权重：条目自带的 weight（来自 scripts/sources.mjs）
 *   - 主题关键词：命中一组 +4，封顶 +12，同时作为条目标签
 *   - 周内新鲜度：周一 0 → 周日 6
 * 同一来源每周最多 3 条，防止单个高产源刷屏；同分按发布时间倒序。
 */
export const WEEKLY_LIMIT = 10;
export const PER_SOURCE_LIMIT = 3;
export const TOPIC_BONUS = 4;
export const TOPIC_BONUS_MAX = 12;

/** 主题关键词与标签：标题 + 摘要里命中任意一个即算该主题 */
export const TOPIC_RULES = [
  { tag: '模型发布', re: /发布|推出|上线|release|launch|introduc|unveil|announc/i },
  { tag: 'Agent', re: /agent|智能体|claude code|cursor|mcp|computer use/i },
  { tag: 'RAG', re: /\brag\b|检索增强|retrieval[- ]augmented/i },
  { tag: '推理', re: /reasoning|推理|思维链|chain[- ]of[- ]thought/i },
  { tag: '开源', re: /open[- ]?source|open[- ]?weights?|开源/i },
  { tag: '工具', re: /工具|框架|framework|sdk|plugin|插件|\bcli\b|\btool\b/i },
  { tag: '论文', re: /arxiv|\bpaper\b|论文|preprint/i },
];

const DAY_MS = 24 * 60 * 60 * 1000;
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

function pad2(value) {
  return String(value).padStart(2, '0');
}

function ymdFromUtc(date) {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function parseYmd(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  return { y, m, d };
}

/** ISO 时间 → 北京时间口径的 YYYY-MM-DD（归档口径与站点其余部分一致） */
export function beijingDateOf(iso) {
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return '';
  return ymdFromUtc(new Date(ms + BEIJING_OFFSET_MS));
}

/** 日期所在周的周一（week key 就是周一日期） */
export function weekStartOf(dateStr) {
  const parts = parseYmd(dateStr);
  if (!parts) return '';
  const utc = Date.UTC(parts.y, parts.m - 1, parts.d);
  const dow = new Date(utc).getUTCDay(); // 0=周日
  const offset = (dow + 6) % 7; // 周一=0
  return ymdFromUtc(new Date(utc - offset * DAY_MS));
}

/** 周一 → 同周周日 */
export function weekEndOf(weekStart) {
  const parts = parseYmd(weekStart);
  if (!parts) return '';
  return ymdFromUtc(new Date(Date.UTC(parts.y, parts.m - 1, parts.d + 6)));
}

function dayDiff(fromDate, toDate) {
  const from = parseYmd(fromDate);
  const to = parseYmd(toDate);
  if (!from || !to) return 0;
  return Math.round(
    (Date.UTC(to.y, to.m - 1, to.d) - Date.UTC(from.y, from.m - 1, from.d)) / DAY_MS,
  );
}

/** 按北京时间周聚合，周倒序、周内按发布时间倒序 */
export function groupByWeek(items) {
  const groups = new Map();
  for (const item of items ?? []) {
    if (!item || !item.publishedAt) continue;
    const date = beijingDateOf(item.publishedAt);
    if (!date) continue;
    const week = weekStartOf(date);
    if (!week) continue;
    if (!groups.has(week)) groups.set(week, []);
    groups.get(week).push(item);
  }
  return [...groups.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([week, list]) => ({
      week,
      start: week,
      end: weekEndOf(week),
      items: list.sort(
        (a, b) =>
          (new Date(b.publishedAt).getTime() || 0) - (new Date(a.publishedAt).getTime() || 0),
      ),
    }));
}

/** 命中的主题标签，顺序跟随 TOPIC_RULES */
export function topicTagsOf(item) {
  const text = `${item?.title ?? ''} ${item?.summary ?? ''}`;
  return TOPIC_RULES.filter((rule) => rule.re.test(text)).map((rule) => rule.tag);
}

/** 单条打分：weight + 主题加分（封顶）+ 周内新鲜度（0–6） */
export function scoreItem(item, weekStart) {
  const weight = Number.isFinite(item?.weight) ? item.weight : 0;
  const topics = topicTagsOf(item);
  const topicBonus = Math.min(TOPIC_BONUS_MAX, topics.length * TOPIC_BONUS);
  const date = beijingDateOf(item?.publishedAt);
  const day = date && weekStart ? Math.max(0, Math.min(6, dayDiff(weekStart, date))) : 0;
  return { weight, topics, topicBonus, freshness: day, score: weight + topicBonus + day };
}

/** 分数降序 → 发布时间降序 → id 升序，保证构建确定性 */
function compareEntries(a, b) {
  if (b.score !== a.score) return b.score - a.score;
  const timeA = new Date(a.item.publishedAt).getTime() || 0;
  const timeB = new Date(b.item.publishedAt).getTime() || 0;
  if (timeB !== timeA) return timeB - timeA;
  const idA = a.item.id ?? '';
  const idB = b.item.id ?? '';
  return idA < idB ? -1 : idA > idB ? 1 : 0;
}

/**
 * 一周内选题：
 * 1) 按 canonicalUrl 去重（同链接保留得分高的）
 * 2) 分数降序
 * 3) 贪心取前 limit 条，同 sourceId 最多 perSource 条
 * 返回带 rank（1 起）的条目。
 */
export function pickWeekly(items, weekStart, options = {}) {
  const limit = options.limit ?? WEEKLY_LIMIT;
  const perSource = options.perSource ?? PER_SOURCE_LIMIT;

  const byUrl = new Map();
  for (const item of items ?? []) {
    if (!item) continue;
    const entry = { item, ...scoreItem(item, weekStart) };
    const key = item.canonicalUrl || item.url || item.id || '';
    const prev = byUrl.get(key);
    if (!prev || compareEntries(entry, prev) < 0) byUrl.set(key, entry);
  }

  const sorted = [...byUrl.values()].sort(compareEntries);
  const picked = [];
  const sourceCounts = new Map();
  for (const entry of sorted) {
    if (picked.length >= limit) break;
    const sourceId = entry.item.sourceId || entry.item.sourceName || '';
    const used = sourceCounts.get(sourceId) ?? 0;
    if (used >= perSource) continue;
    sourceCounts.set(sourceId, used + 1);
    picked.push(entry);
  }
  return picked.map((entry, index) => ({ ...entry, rank: index + 1 }));
}

/** 所有周：只收 AI 频道，每周带 top N 精选（周倒序） */
export function buildBriefWeeks(items, options = {}) {
  const aiItems = (items ?? []).filter((item) => item && item.channel === 'ai');
  return groupByWeek(aiItems)
    .map((group) => ({
      week: group.week,
      start: group.start,
      end: group.end,
      total: group.items.length,
      picks: pickWeekly(group.items, group.week, options),
    }))
    .filter((entry) => entry.picks.length > 0);
}
