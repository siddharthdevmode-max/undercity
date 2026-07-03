import js from "@eslint/js";
import tseslint from "typescript-eslint";

/**
 * Module boundary helper.
 * Each module folder name maps to its allowed import pattern.
 * Cross-module imports MUST go through the barrel index.ts.
 * Blueprint §1.2 — enforced by tooling, not convention.
 */
const MODULE_NAMES = [
  "analytics",
  "characters",
  "combat",
  "economy",
  "identity",
  "moderation",
  "notifications",
  "social",
  "systems",
  "world",
];

// Build restriction rules: block deep imports into other modules
function buildModuleBoundaryRestrictions(currentModule) {
  return MODULE_NAMES
    .filter((m) => m !== currentModule)
    .map((m) => ({
      name: `../modules/${m}`,
      message: `Import from "../${m}" barrel (index.ts), not deep paths. Blueprint §1.2.`,
      // This blocks: ../modules/economy/wallet.service
      // But allows:  ../modules/economy (resolves to index.ts)
    }))
    .concat(
      MODULE_NAMES
        .filter((m) => m !== currentModule)
        .map((m) => ({
          name: `../../modules/${m}`,
          message: `Import from "../../${m}" barrel (index.ts), not deep paths. Blueprint §1.2.`,
        }))
    );
}

// Generate per-module overrides
const moduleBoundaryOverrides = MODULE_NAMES.map((moduleName) => ({
  files: [`src/modules/${moduleName}/**/*.ts`],
  rules: {
    "no-restricted-imports": [
      "error",
      {
        paths: [
          // Block deep imports into OTHER modules
          ...MODULE_NAMES
            .filter((m) => m !== moduleName)
            .flatMap((m) => [
              {
                name: `../${m}/analytics.service`,
                message: `Cross-module deep import blocked. Use "../${m}" barrel. Blueprint §1.2.`,
              },
            ]),
        ],
        patterns: [
          // Block any import matching ../otherModule/anything
          // But allow ../otherModule (bare = barrel index.ts)
          ...MODULE_NAMES
            .filter((m) => m !== moduleName)
            .flatMap((m) => [
              {
                group: [`../${m}/*`, `../${m}/**`],
                message: `Cross-module deep import blocked. Import from "../${m}" (barrel) only. Blueprint §1.2.`,
              },
              {
                group: [`../../modules/${m}/*`, `../../modules/${m}/**`],
                message: `Cross-module deep import blocked. Import from "../../modules/${m}" (barrel) only. Blueprint §1.2.`,
              },
            ]),
        ],
      },
    ],
  },
}));

export default tseslint.config(
  // ── Ignores ─────────────────────────────────────────────────
  {
    ignores: [
      "dist/",
      "node_modules/",
      "src/scripts/**",
      "src/__tests__/**",
      "src/test-utils/**",
    ],
  },

  // ── Base rules (all src) ────────────────────────────────────
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["src/**/*.ts"],
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "no-console": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },

  // ── Module boundary enforcement ─────────────────────────────
  ...moduleBoundaryOverrides,
);
