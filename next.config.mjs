/** @type {import('next').NextConfig} */
const noIndexHeader = {
  key: "X-Robots-Tag",
  value: "noindex, nofollow, noarchive",
}

const nextConfig = {
  turbopack: {
    root: process.cwd(),
  },
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      {
        source: "/api/:path*",
        headers: [noIndexHeader],
      },
      {
        source: "/chat",
        headers: [noIndexHeader],
      },
    ]
  },
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.aicarry.online" }],
        destination: "https://aicarry.online/:path*",
        permanent: true,
      },
    ]
  },
}

export default nextConfig
