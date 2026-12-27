// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");
const prettier = require("eslint-config-prettier/flat");

module.exports = defineConfig([
  expoConfig,
  prettier,
  {
    ignores: ["dist/*", ".expo/*", "**/*.gen.ts", "src/features/neuro/data/*"],
  },
  {
    // A colour written into a screen cannot follow the theme.
    files: ["src/**/*.{ts,tsx}"],
    ignores: [
      "**/__tests__/**",
      "src/theme/index.ts",
      "src/app/login.tsx", // navy in every scheme
      "src/features/pulse-bp/exportPdf.ts", // paper
    ],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            ":not(Property[key.name='shadowColor']) > Literal[value=/^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(rgb|hsl)a?[(].*)$/i]",
          message: "Use a colour from useTheme() or makeStyles(); add it to src/theme/index.ts if it is missing.",
        },
      ],
    },
  },
]);
