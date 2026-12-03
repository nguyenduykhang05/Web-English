import { test as base, expect } from '@playwright/test';
export * from '@playwright/test';

// Every browser scenario starts from a clean, isolated MongoMemoryReplSet.
// The reset handler exists only in e2e/server.ts, outside the application API.
export const test = base.extend<{ isolatedData: void }>({
  isolatedData: [
    async ({ request }, use) => {
      const response = await request.post('http://127.0.0.1:4010/__test/reset', {
        headers: { 'x-e2e-reset-token': process.env.E2E_RESET_TOKEN ?? '' },
        timeout: 60_000,
      });
      expect(response.status(), 'Initialize isolated scenario data').toBe(200);
      await use();
    },
    { auto: true },
  ],
});
