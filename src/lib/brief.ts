import type { Item } from '../types';
import {
  PER_SOURCE_LIMIT,
  TOPIC_BONUS,
  TOPIC_BONUS_MAX,
  TOPIC_RULES,
  WEEKLY_LIMIT,
  buildBriefWeeks,
} from '../../scripts/lib/brief.mjs';
import { getAllItems } from './items';

export interface BriefPick {
  rank: number;
  item: Item;
  weight: number;
  topics: string[];
  topicBonus: number;
  freshness: number;
  score: number;
}

export interface BriefWeek {
  week: string;
  start: string;
  end: string;
  total: number;
  picks: BriefPick[];
}

/** 规则常量与主题标签来自纯函数模块，页面上的规则说明与打分逻辑保持同一份来源 */
export const weeklyLimit: number = WEEKLY_LIMIT;
export const perSourceLimit: number = PER_SOURCE_LIMIT;
export const topicBonus: number = TOPIC_BONUS;
export const topicBonusMax: number = TOPIC_BONUS_MAX;
export const topicTags: string[] = TOPIC_RULES.map((rule: { tag: string }) => rule.tag);

/** 构建期从 data/items 的 AI 频道条目聚合出每周精选（周倒序） */
export const briefWeeks: BriefWeek[] = buildBriefWeeks(getAllItems());

export const latestBriefWeek: BriefWeek | null = briefWeeks[0] ?? null;

export function getBriefWeek(week: string): BriefWeek | undefined {
  return briefWeeks.find((entry) => entry.week === week);
}
