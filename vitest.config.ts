import { cloudflareTest } from '@cloudflare/vitest-pool-workers';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'logic', include: ['test/engine/**/*.test.ts', 'test/report/**/*.test.ts', 'test/core/**/*.test.ts'] } },
      {
        plugins: [
          cloudflareTest({
            wrangler: { configPath: './wrangler.jsonc' },
            // 测试工具自带的运行时较旧，只支持到这个日期；线上用 wrangler.jsonc 里的日期
            miniflare: { compatibilityDate: '2026-08-22', bindings: { ADMIN_KEY: 'test-admin', DEV_TIME_SCALE: '0.01' } },
          }),
        ],
        test: { name: 'room', include: ['test/room/**/*.test.ts'], testTimeout: 20_000 },
      },
    ],
  },
});
