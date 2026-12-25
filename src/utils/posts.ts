import { getCollection, type CollectionEntry } from "astro:content";

export type PostEntry = CollectionEntry<"posts">;

export interface PostMeta {
  entry: PostEntry;
  slug: string;
  url: string;
  wordCount: number;
  readingMinutes: number;
  excerpt: string;
}

/** Count CJK characters plus Latin/numeric words for accurate Chinese tech reading time. */
export function countWords(markdown: string): number {
  const plain = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[#>*_~\-[\]()!|]/g, " ");
  const cjk = (plain.match(/[\u4e00-\u9fa5]/g) ?? []).length;
  const latin = (plain.match(/[A-Za-z0-9_]+/g) ?? []).length;
  return cjk + latin;
}

export function estimateReadingMinutes(wordCount: number): number {
  return Math.max(1, Math.ceil(wordCount / 260));
}

export function buildExcerpt(entry: PostEntry, maxLen = 140): string {
  if (entry.data.description?.trim()) return entry.data.description.trim();
  const body = entry.body ?? "";
  const firstParagraph = body
    .replace(/```[\s\S]*?```/g, "")
    .replace(/^#+\s.*$/gm, "")
    .replace(/!\[.*?\]\(.*?\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`>#|]/g, "")
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .find((p) => p.length > 20);
  if (!firstParagraph) return "";
  return firstParagraph.length > maxLen
    ? `${firstParagraph.slice(0, maxLen).trim()}…`
    : firstParagraph;
}

export function formatDateISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatDateEditorial(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${m}.${d} / ${y}`;
}

export async function getPublishedPosts(): Promise<PostMeta[]> {
  const entries = await getCollection("posts", ({ data }) => !data.draft);
  entries.sort((a, b) => {
    if (a.data.pinned !== b.data.pinned) return a.data.pinned ? -1 : 1;
    return b.data.published.getTime() - a.data.published.getTime();
  });

  return entries.map((entry) => {
    const slug = entry.id.replace(/\.(md|mdx)$/, "");
    const wordCount = countWords(entry.body ?? "");
    return {
      entry,
      slug,
      url: `/posts/${slug}/`,
      wordCount,
      readingMinutes: estimateReadingMinutes(wordCount),
      excerpt: buildExcerpt(entry),
    };
  });
}

export function getCategoryCounts(posts: PostMeta[]): Array<[string, number]> {
  const map = new Map<string, number>();
  for (const post of posts) {
    const cat = post.entry.data.category || "notes";
    map.set(cat, (map.get(cat) ?? 0) + 1);
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function getTagCounts(posts: PostMeta[]): Array<[string, number]> {
  const map = new Map<string, number>();
  for (const post of posts) {
    for (const tag of post.entry.data.tags) {
      map.set(tag, (map.get(tag) ?? 0) + 1);
    }
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function getRelatedPosts(current: PostMeta, all: PostMeta[], limit = 3): PostMeta[] {
  const currentTags = new Set(current.entry.data.tags);
  return all
    .filter((p) => p.slug !== current.slug)
    .map((p) => {
      let score = 0;
      if (p.entry.data.category === current.entry.data.category) score += 2;
      for (const tag of p.entry.data.tags) {
        if (currentTags.has(tag)) score += 1;
      }
      return { post: p, score };
    })
    .sort((a, b) => b.score - a.score || b.post.entry.data.published.getTime() - a.post.entry.data.published.getTime())
    .slice(0, limit)
    .map((x) => x.post);
}
