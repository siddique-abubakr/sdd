/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Pages Router uses webpack externals rather than the App-Router serverComponentsExternalPackages.
  // better-sqlite3 is a native module with a prebuilt binary; do not let webpack try to bundle it.
  webpack: (config, { isServer }) => {
    if (isServer) {
      config.externals = config.externals || [];
      config.externals.push({ 'better-sqlite3': 'commonjs better-sqlite3' });
    }
    return config;
  },
};

module.exports = nextConfig;
