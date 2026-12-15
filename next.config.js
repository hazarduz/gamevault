/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "images.igdb.com" },
      { protocol: "https", hostname: "shared.fastly.steamstatic.com" },
      { protocol: "https", hostname: "shared.akamai.steamstatic.com" },
      { protocol: "https", hostname: "cdn.akamai.steamstatic.com" },
      { protocol: "https", hostname: "steamcdn-a.akamaihd.net" },
      { protocol: "https", hostname: "avatars.steamstatic.com" },
      { protocol: "https", hostname: "cdn2.steamgriddb.com" },
      { protocol: "https", hostname: "image.api.playstation.com" },
      { protocol: "https", hostname: "psnobj.prod.dl.playstation.net" },
      { protocol: "https", hostname: "psn-rsc.prod.dl.playstation.net" },
      { protocol: "https", hostname: "i.psnprofiles.com" },
    ],
  },
  experimental: {
    // Keep psn-api out of the server bundle — load at runtime from node_modules
    // to avoid dual CJS/ESM bundling issues.
    serverComponentsExternalPackages: ["psn-api"],
  },
};

module.exports = nextConfig;
