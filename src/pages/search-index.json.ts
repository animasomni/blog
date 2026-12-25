import type { APIRoute } from "astro";
import { formatDateISO, getPublishedPosts } from "@utils/posts";

export const prerender = true;

export const GET: APIRoute = async () => {
  const posts = await getPublishedPosts();
  const payload = posts.map((post) => {
    const plain = (post.entry.body ?? "")
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/[#>*_~`|]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 8000);

    return {
      title: post.entry.data.title,
      slug: post.slug,
      url: post.url,
      date: formatDateISO(post.entry.data.published),
      category: post.entry.data.category,
      tags: post.entry.data.tags,
      description: post.excerpt,
      content: plain,
    };
  });

  return new Response(JSON.stringify(payload), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
};
