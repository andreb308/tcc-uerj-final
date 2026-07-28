# Puppeteer on Vercel Deployment Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Configure Puppeteer for production deployment on Vercel by utilizing `puppeteer-core` and `@sparticuz/chromium` in production, while keeping standard `puppeteer` for local development to circumvent serverless bundle size and environment limitations.

**Architecture:** 
1. Separate dependencies so standard `puppeteer` with its heavy Chromium binary is in `devDependencies` (excluded from production function zip), and `puppeteer-core` with `@sparticuz/chromium` are in `dependencies` for production.
2. Update `next.config.ts` to list `puppeteer-core` and `@sparticuz/chromium` in `serverExternalPackages` so they are not bundled into the serverless functions by Webpack.
3. Modify the Puppeteer launcher in the scraper provider to conditionally import and launch `@sparticuz/chromium` in production and standard `puppeteer` locally.
4. Adjust the scrape API route to set a high execution timeout (`maxDuration`) to prevent premature termination.

**Tech Stack:** Next.js 15.5, TypeScript 5.6, Puppeteer 25.1, @sparticuz/chromium 149.0

---

### Task 1: Package Dependency Configuration

**Files:**
- Modify: [package.json](file:///Users/andre/Repositories/lima-freire/package.json)

**Step 1: Check dependencies in package.json**
Add `puppeteer-core` and `@sparticuz/chromium` under `dependencies`. Keep `puppeteer` under `devDependencies`.

```json
  "dependencies": {
    ...
    "@sparticuz/chromium": "^149.0.0",
    "puppeteer-core": "^25.1.0",
    ...
  }
```

**Step 2: Run npm install**
Run command:
`npm install`
Expected: Success, updating `package-lock.json` with the new production dependencies.

**Step 3: Commit**
```bash
git add package.json package-lock.json
git commit -m "chore: add puppeteer-core and @sparticuz/chromium dependencies"
```

---

### Task 2: Configure Next.js External Packages

**Files:**
- Modify: [next.config.ts](file:///Users/andre/Repositories/lima-freire/next.config.ts)

**Step 1: Add serverExternalPackages to NextConfig**
Update `next.config.ts` to prevent webpack from bundling these libraries.

```typescript
const nextConfig: NextConfig = {
  ...
  serverExternalPackages: ["puppeteer-core", "@sparticuz/chromium"],
  ...
};
```

**Step 2: Verify config syntax**
Run build test:
`npm run build`
Expected: Next.js build succeeds without syntax/config errors.

**Step 3: Commit**
```bash
git add next.config.ts
git commit -m "chore: configure serverExternalPackages in next.config.ts"
```

---

### Task 3: Refactor Browser Launch Logic in Scraper Provider

**Files:**
- Modify: [PuppeteerProcessoScraperProvider.ts](file:///Users/andre/Repositories/lima-freire/src/infrastructure/providers/PuppeteerProcessoScraperProvider.ts)

**Step 1: Remove static puppeteer import**
Delete line 2:
```typescript
-import puppeteer from 'puppeteer';
```

**Step 2: Add helper function `launchBrowser` using dynamic imports**
Create the helper function to conditionally load packages depending on environment:

```typescript
  private async launchBrowser(tempProfileDir: string) {
    if (process.env.NODE_ENV === 'production') {
      const chromium = (await import('@sparticuz/chromium')).default;
      const puppeteerCore = (await import('puppeteer-core')).default;

      return puppeteerCore.launch({
        args: chromium.args,
        defaultViewport: chromium.defaultViewport,
        executablePath: await chromium.executablePath(),
        headless: chromium.headless,
      });
    } else {
      const puppeteerLocal = (await import('puppeteer')).default;
      return puppeteerLocal.launch({
        headless: true,
        userDataDir: tempProfileDir,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-blink-features=AutomationControlled',
          '--user-agent=Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        ],
      });
    }
  }
```

**Step 3: Update `scrape` to call the new helper**
In the `scrape` method, replace:
```typescript
-      browser = await puppeteer.launch({
-        headless: true,
-        userDataDir: tempProfileDir,
-        args: [
-          '--no-sandbox',
-          '--disable-setuid-sandbox',
-          '--disable-blink-features=AutomationControlled',
-          '--user-agent=Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
-        ],
-      });
+      browser = await this.launchBrowser(tempProfileDir);
```

**Step 4: Commit**
```bash
git add src/infrastructure/providers/PuppeteerProcessoScraperProvider.ts
git commit -m "feat: implement environment-aware browser launch in PuppeteerProcessoScraperProvider"
```

---

### Task 4: Add Unit Tests for Browser Launch Logic

**Files:**
- Create: `src/infrastructure/providers/__tests__/PuppeteerProcessoScraperProvider.spec.ts`

**Step 1: Write test case to mock and verify launch arguments**
Create the test file to test both production and local development launch configs:

```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { PuppeteerProcessoScraperProvider } from "../PuppeteerProcessoScraperProvider";

const mockLaunch = vi.fn().mockResolvedValue({
  newPage: vi.fn().mockResolvedValue({
    setViewport: vi.fn(),
    goto: vi.fn().mockRejectedValue(new Error("Test exit early")),
    close: vi.fn(),
  }),
  close: vi.fn(),
});

vi.mock("puppeteer-core", () => ({
  default: {
    launch: (...args: any[]) => mockLaunch("puppeteer-core", ...args),
  },
}));

vi.mock("puppeteer", () => ({
  default: {
    launch: (...args: any[]) => mockLaunch("puppeteer", ...args),
  },
}));

vi.mock("@sparticuz/chromium", () => ({
  default: {
    args: ["--mock-arg"],
    defaultViewport: { width: 100, height: 100 },
    executablePath: vi.fn().mockResolvedValue("/mock/executable"),
    headless: "shell",
  },
}));

describe("PuppeteerProcessoScraperProvider Launch Behavior", () => {
  const originalEnv = process.env.NODE_ENV;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
  });

  it("deve usar puppeteer-core e @sparticuz/chromium em ambiente de producao", async () => {
    process.env.NODE_ENV = "production";
    const provider = new PuppeteerProcessoScraperProvider();

    try {
      await provider.scrape("0800123-45.2026.8.19.0001");
    } catch (e) {
      // Ignorar erro do goto mockado
    }

    expect(mockLaunch).toHaveBeenCalledWith("puppeteer-core", expect.objectContaining({
      args: ["--mock-arg"],
      executablePath: "/mock/executable",
      headless: "shell",
    }));
  });

  it("deve usar o puppeteer local em ambiente de desenvolvimento", async () => {
    process.env.NODE_ENV = "development";
    const provider = new PuppeteerProcessoScraperProvider();

    try {
      await provider.scrape("0800123-45.2026.8.19.0001");
    } catch (e) {
      // Ignorar erro do goto mockado
    }

    expect(mockLaunch).toHaveBeenCalledWith("puppeteer", expect.objectContaining({
      headless: true,
    }));
  });
});
```

**Step 2: Run tests to verify implementation**
Run command:
`npx vitest run src/infrastructure/providers/__tests__/PuppeteerProcessoScraperProvider.spec.ts`
Expected: All tests pass.

**Step 3: Commit**
```bash
git add src/infrastructure/providers/__tests__/PuppeteerProcessoScraperProvider.spec.ts
git commit -m "test: add launch behavior unit tests for PuppeteerProcessoScraperProvider"
```

---

### Task 5: Configure API Route Execution Limits

**Files:**
- Modify: [route.ts](file:///Users/andre/Repositories/lima-freire/src/app/api/processo/scrape/route.ts)

**Step 1: Export maxDuration configuration**
Add `maxDuration` to route configuration to override Vercel's default timeout limits:

```typescript
export const maxDuration = 60; // Allows up to 60 seconds (requires Vercel Pro)
```

**Step 2: Verify build**
Run:
`npm run build`
Expected: Next.js build succeeds with correct routes.

**Step 3: Commit**
```bash
git add src/app/api/processo/scrape/route.ts
git commit -m "chore: set route maxDuration to 60 seconds for scraper"
```
