import type { Metadata } from "next"

export const SITE_URL = new URL("https://aicarry.online")
export const SITE_NAME = "AiCarry"
export const NO_INDEX_ROBOTS = {
  index: false,
  follow: false,
  nocache: true,
} satisfies NonNullable<Metadata["robots"]>


const DEFAULT_OG_IMAGE = {
  url: new URL("/og-image.jpg", SITE_URL).toString(),
  width: 1200,
  height: 630,
  alt: SITE_NAME + " — AI-анализ спортивных матчей",
}

export function absoluteUrl(path: string): string {
  const normalizedPath = "/" + path.replace(/^\/+/, "")
  return new URL(normalizedPath, SITE_URL).toString()
}

export function createPageMetadata({
  title,
  description,
  path,
  type = "website",
  absoluteTitle = false,
}: {
  title: string
  description: string
  path: string
  type?: "website" | "article"
  absoluteTitle?: boolean
}): Metadata {
  const url = absoluteUrl(path)

  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: {
      canonical: url,
    },
    openGraph: {
      type,
      locale: "ru_RU",
      url,
      siteName: SITE_NAME,
      title,
      description,
      images: [DEFAULT_OG_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [DEFAULT_OG_IMAGE.url],
    },
  }
}

export function serializeJsonLd(value: unknown): string {
  const serialized = JSON.stringify(value)
  if (serialized === undefined) throw new TypeError("JSON-LD value must be serializable")

  return serialized
    .replace(/&/g, "\\u0026")
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029")
}
