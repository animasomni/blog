import { siteConfig } from "@config/site";
import type { PostMeta } from "@utils/posts";

type JsonLdNode = Record<string, unknown>;

const JSON_LD_ESCAPE_MAP: Record<string, string> = {
  "<": "\\u003c",
  ">": "\\u003e",
  "&": "\\u0026",
  "\u2028": "\\u2028",
  "\u2029": "\\u2029",
};

function absUrl(path: string, siteUrl: string): string {
  return new URL(path, siteUrl).toString();
}

function buildAuthorNode(siteUrl: string): JsonLdNode {
  const homeUrl = absUrl("/", siteUrl);
  const knowsAbout = Array.from(
    new Set(siteConfig.stackGroups.flatMap((group) => group.tags))
  );

  return {
    "@type": "Person",
    "@id": `${homeUrl}#person`,
    name: siteConfig.author.name,
    alternateName: siteConfig.author.handle,
    url: absUrl("/about/", siteUrl),
    description: siteConfig.author.bio,
    jobTitle: siteConfig.author.role,
    sameAs: [siteConfig.author.githubUrl],
    knowsAbout,
  };
}

export function buildWebSiteJsonLd(siteUrl: string): JsonLdNode {
  const homeUrl = absUrl("/", siteUrl);
  const author = buildAuthorNode(siteUrl);

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${homeUrl}#website`,
        url: homeUrl,
        name: siteConfig.title,
        alternateName: `${siteConfig.title} · ${siteConfig.subtitle}`,
        description: siteConfig.description,
        inLanguage: siteConfig.lang,
        author: { "@id": author["@id"] },
        publisher: { "@id": author["@id"] },
      },
      author,
    ],
  };
}

export function buildPersonJsonLd(siteUrl: string): JsonLdNode {
  const aboutUrl = absUrl("/about/", siteUrl);

  return {
    "@context": "https://schema.org",
    ...buildAuthorNode(siteUrl),
    mainEntityOfPage: {
      "@type": "ProfilePage",
      "@id": aboutUrl,
      url: aboutUrl,
      inLanguage: siteConfig.lang,
    },
  };
}

export function buildArticleJsonLd(
  post: PostMeta,
  siteUrl: string,
  ogImageUrl: string
): JsonLdNode {
  const homeUrl = absUrl("/", siteUrl);
  const archiveUrl = absUrl("/archive/", siteUrl);
  const postUrl = absUrl(post.url, siteUrl);
  const imageUrl = absUrl(ogImageUrl, siteUrl);
  const { title, published, updated, category, tags, author, licenseUrl } =
    post.entry.data;

  const authorName = author || siteConfig.author.name;
  const siteAuthor = buildAuthorNode(siteUrl);
  const articleAuthor: JsonLdNode =
    authorName === siteConfig.author.name
      ? siteAuthor
      : { "@type": "Person", name: authorName };

  const blogPosting: JsonLdNode = {
    "@type": "BlogPosting",
    "@id": `${postUrl}#article`,
    headline: title,
    description: post.excerpt || siteConfig.description,
    url: postUrl,
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": postUrl,
    },
    image: {
      "@type": "ImageObject",
      url: imageUrl,
      width: 1200,
      height: 630,
    },
    datePublished: published.toISOString(),
    dateModified: (updated ?? published).toISOString(),
    inLanguage: siteConfig.lang,
    articleSection: category,
    wordCount: post.wordCount,
    timeRequired: `PT${post.readingMinutes}M`,
    license: licenseUrl || siteConfig.license.url,
    author: articleAuthor,
    publisher: siteAuthor,
    isPartOf: {
      "@type": "WebSite",
      "@id": `${homeUrl}#website`,
      name: siteConfig.title,
      url: homeUrl,
    },
  };

  if (tags.length > 0) {
    blogPosting.keywords = tags;
  }

  const breadcrumbList: JsonLdNode = {
    "@type": "BreadcrumbList",
    "@id": `${postUrl}#breadcrumb`,
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "首页",
        item: homeUrl,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "文章",
        item: archiveUrl,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: title,
        item: postUrl,
      },
    ],
  };

  return {
    "@context": "https://schema.org",
    "@graph": [blogPosting, breadcrumbList],
  };
}

export function buildLabJsonLd(siteUrl: string): JsonLdNode {
  const homeUrl = absUrl("/", siteUrl);
  const labUrl = absUrl("/lab/", siteUrl);
  const ogImageUrl = absUrl("/og/lab.svg", siteUrl);
  const author = buildAuthorNode(siteUrl);

  const collectionPage: JsonLdNode = {
    "@type": "CollectionPage",
    "@id": `${labUrl}#page`,
    url: labUrl,
    name: `交互实验室 · ${siteConfig.title}`,
    description:
      "animasomni 硬核交互实验室：回溯剪枝与排班约束求解器、MySQL 临时表与 B+Tree 页分裂模拟、超新星核 3D 粒子与音频律动沙盒。",
    inLanguage: siteConfig.lang,
    image: {
      "@type": "ImageObject",
      url: ogImageUrl,
      width: 1200,
      height: 630,
    },
    author: { "@id": author["@id"] },
    publisher: { "@id": author["@id"] },
    isPartOf: {
      "@type": "WebSite",
      "@id": `${homeUrl}#website`,
      name: siteConfig.title,
      url: homeUrl,
    },
  };

  const breadcrumbList: JsonLdNode = {
    "@type": "BreadcrumbList",
    "@id": `${labUrl}#breadcrumb`,
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "首页",
        item: homeUrl,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "交互实验室",
        item: labUrl,
      },
    ],
  };

  return {
    "@context": "https://schema.org",
    "@graph": [collectionPage, breadcrumbList, author],
  };
}

export function serializeJsonLd(data: unknown): string {
  const json = JSON.stringify(data === undefined ? null : data);
  return json.replace(
    /[<>&\u2028\u2029]/g,
    (ch) => JSON_LD_ESCAPE_MAP[ch] ?? ch
  );
}
