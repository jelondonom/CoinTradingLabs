import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'properties/**/*.test.ts',
      'indicators/**/*.test.ts',
      'security/**/*.test.ts',
      'protection/**/*.test.ts',
      'audit/**/*.test.ts',
      'load/**/*.test.ts',
    ],
    passWithNoTests: false,
  },
});
