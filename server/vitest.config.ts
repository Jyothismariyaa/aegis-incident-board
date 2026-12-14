import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // Unit tests need no real database: the config only has to pass validation.
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_URL: 'postgresql://test:test@localhost:5999/unused',
      SESSION_SECRET: 'test-secret-that-is-long-enough',
    },
  },
});
