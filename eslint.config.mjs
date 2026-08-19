// eslint-config-next 16 ships a native flat config, so FlatCompat is neither
// needed nor compatible with it.
import coreWebVitals from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

const config = [
  ...coreWebVitals,
  ...typescript,
  {
    ignores: [
      "etl/**",
      "Twilio number call setup/**",
      "supabase/**",
      ".next/**",
      "node_modules/**",
      "src/lib/database.types.ts", // generated
    ],
  },
];

export default config;
