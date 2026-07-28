# Fix Puppeteer Vercel Tracing Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Resolve the missing `@sparticuz/chromium/bin` directory error on Vercel by configuring Next.js's output file tracing to explicitly bundle the Chromium binary files with the scrape API route function.

**Architecture:**
- Modify `next.config.ts` to include `outputFileTracingIncludes` which maps the `/api/processo/scrape` route to the `@sparticuz/chromium/bin` files.
- This ensures Vercel's Node File Trace (NFT) uploads the required Chromium assets with the serverless function zip.

**Tech Stack:** Next.js 15.5, TypeScript 5.6, @sparticuz/chromium 149.0

---

### Task 1: Update Next.js Config for File Tracing

**Files:**
- Modify: [next.config.ts](file:///Users/andre/Repositories/lima-freire/next.config.ts)

**Step 1: Add outputFileTracingIncludes to next.config.ts**
Add `outputFileTracingIncludes` property inside `nextConfig` mapping `/api/processo/scrape` to `node_modules/@sparticuz/chromium/bin/**/*`.

```typescript
const nextConfig: NextConfig = {
  serverExternalPackages: ["puppeteer-core", "@sparticuz/chromium"],
  outputFileTracingIncludes: {
    "/api/processo/scrape": ["node_modules/@sparticuz/chromium/bin/**/*"],
  },
  ...
};
```

**Step 2: Verify build**
Run:
`yarn build`
Expected: The Next.js project builds successfully without tracing errors.

**Step 3: Commit changes**
```bash
git add next.config.ts
git commit -m "chore: add @sparticuz/chromium bin tracing to next.config.ts"
```
