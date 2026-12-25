export type NoteColor =
  | "cyan"
  | "violet"
  | "rose"
  | "blue"
  | "green"
  | "amber"
  | "cream";

export interface GuestbookNote {
  id: string;
  content: string;
  author: string;
  color: NoteColor;
  emoji: string;
  /** Position in percentage (0–100) relative to board width/height */
  x: number;
  y: number;
  /** Gentle organic tilt in degrees */
  rotate: number;
  createdAt: string;
  /** Local user-authored flag (allows visitor to remove their own local note) */
  local?: boolean;
  pinned?: boolean;
}

export const NOTE_COLORS: ReadonlyArray<{ id: NoteColor; label: string }> = [
  { id: "cyan", label: "青色" },
  { id: "violet", label: "紫色" },
  { id: "rose", label: "粉色" },
  { id: "blue", label: "蓝色" },
  { id: "green", label: "绿色" },
  { id: "amber", label: "橙色" },
  { id: "cream", label: "米黄" },
];

export const NOTE_EMOJIS = [
  "✦",
  "🚀",
  "☕",
  "🎧",
  "💡",
  "🔥",
  "🌙",
  "💻",
  "🎉",
  "🌊",
] as const;

export const guestbookConfig = {
  /**
   * Remote REST API endpoint for cross-visitor persistence (e.g. guestbook-server Docker service):
   * - Set PUBLIC_GUESTBOOK_API in .env, or write the URL directly here.
   * - Leave empty to store messages & dragged positions in browser localStorage.
   */
  apiUrl: (import.meta.env.PUBLIC_GUESTBOOK_API || "").trim(),
  storageKey: "animasomni-guestbook-v1",
  maxLength: 120,
  pageSize: 8,
  defaultAuthor: "星海旅人",
  seedNotes: [
    {
      id: "seed-welcome",
      content:
        "欢迎来到 animasomni 的便签墙！随便拖一张便签挪个位置，或者贴一张属于你的想法在这里。",
      author: "animasomni",
      color: "cyan",
      emoji: "✦",
      x: 5,
      y: 8,
      rotate: -1.8,
      createdAt: "2026-04-25",
      pinned: true,
    },
    {
      id: "seed-timefold",
      content:
        "Timefold Solver 那篇 BigDecimal 踩坑太真实了，换成 long 缩放后求解速度直接起飞。",
      author: "Java 后端路人",
      color: "violet",
      emoji: "🚀",
      x: 37,
      y: 12,
      rotate: 2.1,
      createdAt: "2026-04-28",
    },
    {
      id: "seed-music",
      content:
        "边听歌单里的《使一颗心免于哀伤》边看超新星核粒子转圈，氛围感拉满！",
      author: "夜航船",
      color: "rose",
      emoji: "🎧",
      x: 68,
      y: 9,
      rotate: -2.2,
      createdAt: "2026-05-02",
    },
    {
      id: "seed-mysql",
      content:
        "MySQL 会话级临时表与连接池复用那个坑以前线上真遇到过，整理得很透彻。",
      author: "DBA 观察员",
      color: "amber",
      emoji: "💡",
      x: 16,
      y: 52,
      rotate: 1.6,
      createdAt: "2026-05-06",
    },
    {
      id: "seed-speed",
      content:
        "Astro 7 + 极简架构打开确实秒开，手机端排版也很顺手，蹲更多算法与 AI 工程笔记！",
      author: "全栈同好",
      color: "green",
      emoji: "☕",
      x: 52,
      y: 54,
      rotate: -1.4,
      createdAt: "2026-05-10",
    },
  ] satisfies GuestbookNote[],
} as const;
