import type { NextConfig } from "next";

const config: NextConfig = {
  devIndicators: false,
  // Server actions receive private profile fields and email verification codes.
  logging: { serverFunctions: false },
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
