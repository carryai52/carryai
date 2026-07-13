import type React from "react"
import type { Metadata } from "next"
import { Space_Grotesk, Inter } from "next/font/google"
import { Analytics } from "@vercel/analytics/next"
import { I18nProvider } from "@/lib/i18n"
import { preferenceBootstrapScript } from "@/lib/preferences"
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

export const metadata: Metadata = {
  metadataBase: new URL("https://aicarry.online"),
  title: {
    default: "aicarry — AI-анализ спортивных матчей",
    template: "%s | aicarry",
  },
  description:
    "aicarry анализирует форму команд, очные встречи и актуальные данные, чтобы дать аргументированный прогноз матча.",
  applicationName: "aicarry",
  authors: [{ name: "aicarry" }],
  creator: "aicarry",
  publisher: "aicarry",
  openGraph: {
    type: "website",
    locale: "ru_RU",
    url: "/",
    siteName: "aicarry",
    title: "aicarry — AI-анализ спортивных матчей",
    description: "Аргументированные прогнозы на основе формы, статистики и контекста матча.",
    images: [{ url: "/og-image.jpg", width: 1200, height: 630, alt: "aicarry" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "aicarry — AI-анализ спортивных матчей",
    description: "Аргументированные прогнозы на основе формы, статистики и контекста матча.",
    images: ["/og-image.jpg"],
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
