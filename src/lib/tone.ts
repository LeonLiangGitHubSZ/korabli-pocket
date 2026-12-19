// 分区配色：对比表的分区标题、详情页的卡片共用一套颜色，颜色本身写在 styles.css 的 .t-xxx 里
export type Tone = "base" | "hull" | "armor" | "main" | "sec" | "torp" | "aa" | "cons" | "rage";

/** 分区标题旁边的英文小字（游戏界面的风格，只是装饰） */
export const TONE_TAG: Record<Tone, string> = {
  base: "GENERAL",
  hull: "HULL",
  armor: "ARMOR",
  main: "MAIN BATTERY",
  sec: "SECONDARY",
  torp: "TORPEDOES",
  aa: "AA DEFENSE",
  cons: "CONSUMABLES",
  rage: "COMBAT INSTRUCTION",
};
