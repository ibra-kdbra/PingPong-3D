import js from "@eslint/js";
import hooks from "eslint-plugin-react-hooks";
import globals from "globals";

export default [
  { ignores: ["docs/", "artifact-dist/", "public/"] },
  js.configs.recommended,
  {
    files: ["**/*.{js,jsx,mjs}"],
    languageOptions: {
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser, __BUILD_ID__: "readonly", __PAD_PAGE__: "readonly" },
    },
    plugins: { "react-hooks": hooks },
    // Only the two rules that find bugs. The plugin's newer compiler rules
    // object to refs written during a frame, which is how a 3D scene works.
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
  {
    files: ["tests/**", "scripts/**", "*.config.js"],
    languageOptions: { globals: globals.node },
  },
];
