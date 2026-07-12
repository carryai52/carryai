import type React from "react"
import type { Metadata } from "next"
import { Space_Grotesk, Inter } from "next/font/google"
import { Analytics } from "@vercel/analytics/next"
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
  metadataBase: new URL("https://carryai.vercel.app"),
  title: {
    default: "CarryAI — анализ спортивных матчей",
    template: "%s | CarryAI",
  },
  description:
    "CarryAI анализирует форму команд, очные встречи и актуальные данные, чтобы дать аргументированный прогноз матча.",
  applicationName: "CarryAI",
  authors: [{ name: "CarryAI" }],
  creator: "CarryAI",
  publisher: "CarryAI",
  openGraph: {
    type: "website",
    locale: "ru_RU",
    url: "/",
    siteName: "CarryAI",
    title: "CarryAI — анализ спортивных матчей",
    description: "Аргументированные прогнозы на основе формы, статистики и контекста матча.",
  },
  twitter: {
    card: "summary",
    title: "CarryAI — анализ спортивных матчей",
    description: "Аргументированные прогнозы на основе формы, статистики и контекста матча.",
  },
  icons: {
    icon: [
      {
        url: "/icon-light-32x32.png",
        media: "(prefers-color-scheme: light)",
      },
      {
        url: "/icon-dark-32x32.png",
        media: "(prefers-color-scheme: dark)",
      },
      {
        url: "/icon.svg",
        type: "image/svg+xml",
      },
    ],
    apple: "/apple-icon.png",
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="ru">
      <body className={`${inter.variable} ${spaceGrotesk.variable} font-sans antialiased`}>
        {children}
        <Analytics />
      </body>
    </html>
  )
}
