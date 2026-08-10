/** @type {import('next').NextConfig} */
const nextConfig = {
  // serialport is a native addon (.node binary). Webpack cannot bundle it, so
  // it must be required at runtime instead — without this the import fails
  // silently on the server and the app reports "no printer detected".
  experimental: {
    serverComponentsExternalPackages: ["serialport", "@serialport/bindings-cpp"],
  },
};

export default nextConfig;
