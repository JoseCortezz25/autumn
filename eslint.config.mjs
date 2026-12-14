import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'src-tauri/**',
      '.claude/hooks/**',
      '.opencode/hooks/**',
      'scripts/**',
      'playwright-report/**',
      'test-results/**'
    ]
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_'
        }
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        {
          prefer: 'type-imports',
          fixStyle: 'separate-type-imports'
        }
      ],
      'no-console': 'warn',
      camelcase: [
        'error',
        {
          properties: 'always',
          allow: [
            'validation_failed',
            'not_found',
            'permission_denied',
            'storage_error',
            'internal_error'
          ]
        }
      ]
    }
  },
  {
    // MCP sidecar (Bun + TypeScript). Persistence rows keep SQLite's
    // snake_case column names, so the UI-only `camelcase` rule does not apply.
    files: ['mcp/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_'
        }
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        {
          prefer: 'type-imports',
          fixStyle: 'separate-type-imports'
        }
      ],
      'no-console': 'error'
    }
  },
  {
    // Playwright suite. The IPC mock is keyed by Tauri command names
    // (snake_case), so the UI-only `camelcase` rule does not apply.
    files: ['tests/e2e/**/*.ts', 'playwright.config.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_'
        }
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        {
          prefer: 'type-imports',
          fixStyle: 'separate-type-imports'
        }
      ],
      'no-console': 'error'
    }
  }
);
