import type React from "react"
import type { Metadata } from "next"
import { Space_Grotesk, Inter } from "next/font/google"
import { Analytics } from "@vercel/analytics/next"
import { I18nProvider } from "@/lib/i18n"
import { preferenceBootstrapScript } from "@/lib/preferences"
import { absoluteUrl, serializeJsonLd, SITE_NAME, SITE_URL } from "@/lib/seo"
import "./globals.css"
import "flag-icons/css/flag-icons.min.css"

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-heading",
  display: "swap",
})

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-body",
  display: "swap",
})

const siteStructuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": absoluteUrl("/") + "#organization",
      name: SITE_NAME,
      alternateName: "aicarry",
      url: absoluteUrl("/"),
      logo: {
        "@type": "ImageObject",
        url: absoluteUrl("/android-chrome-512x512.png"),
        width: 512,
        height: 512,
      },
      email: "support@aicarry.online",
    },
    {
      "@type": "WebSite",
      "@id": absoluteUrl("/") + "#website",
      name: SITE_NAME,
      alternateName: "aicarry",
      url: absoluteUrl("/"),
      inLanguage: "ru",
      publisher: { "@id": absoluteUrl("/") + "#organization" },
    },
  ],
}

export const metadata: Metadata = {
  metadataBase: SITE_URL,
  title: {
    default: "AiCarry — AI-анализ спортивных матчей",
    template: "%s | " + SITE_NAME,
  },
  description:
    "AiCarry анализирует форму команд, очные встречи и актуальные данные, чтобы дать аргументированный прогноз матча.",
  applicationName: SITE_NAME,
  authors: [{ name: SITE_NAME }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    type: "website",
    locale: "ru_RU",
    url: absoluteUrl("/"),
    siteName: SITE_NAME,
    title: "AiCarry — AI-анализ спортивных матчей",
    description: "Аргументированные прогнозы на основе формы, статистики и контекста матча.",
    images: [{ url: absoluteUrl("/og-image.jpg"), width: 1200, height: 630, alt: "AiCarry — AI-анализ спортивных матчей" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "AiCarry — AI-анализ спортивных матчей",
    description: "Аргументированные прогнозы на основе формы, статистики и контекста матча.",
    images: [absoluteUrl("/og-image.jpg")],
  },
  verification: {
    google: process.env.GOOGLE_SITE_VERIFICATION || undefined,
    yandex: process.env.YANDEX_SITE_VERIFICATION || undefined,
  },
  icons: {
    icon: [{ url: "/favicon.ico" }, { url: "/favicon.svg", type: "image/svg+xml" }],
    apple: "/apple-touch-icon.png",
  },
  manifest: "/site.webmanifest",
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(siteStructuredData) }}
        />
        <script
          dangerouslySetInnerHTML={{
            __html: preferenceBootstrapScript,
          }}
        />
      </head>
      <body className={`${inter.variable} ${spaceGrotesk.variable} font-sans antialiased`}>
        <I18nProvider>{children}</I18nProvider>
        <Analytics />
      </body>
    </html>
  )
}
