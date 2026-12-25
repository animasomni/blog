import rss from "@astrojs/rss";
import type { APIContext } from "astro";
import { siteConfig } from "@config/site";
import { getPublishedPosts } from "@utils/posts";

export async function GET(context: APIContext) {
  const posts = (await getPublishedPosts()).sort(
    (a, b) => b.entry.data.published.getTime() - a.entry.data.published.getTime()
  );
  return rss({
    title: siteConfig.title,
    description: siteConfig.description,
    site: context.site ?? siteConfig.siteUrl,
    items: posts.map((post) => ({
      title: post.entry.data.title,
      pubDate: post.entry.data.published,
      description: post.excerpt,
      link: post.url,
      categories: [...new Set([post.entry.data.category, ...post.entry.data.tags].filter(Boolean))],
    })),
    customData: `<language>${siteConfig.lang}</language>`,
  });
}
