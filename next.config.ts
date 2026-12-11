import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/api/catalog/factory/pdf": ["./assets/fonts/*", "./assets/textures/*"],
    "/api/catalog/factory/fonts": ["./assets/fonts/*"],
    "/api/catalog/factory/textures": ["./assets/textures/*"],
    "/api/trade-documents/*/pdf": ["./assets/trade-documents/**/*"],
    "/api/trade-documents/*/issue": ["./assets/trade-documents/**/*"],
  },
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
