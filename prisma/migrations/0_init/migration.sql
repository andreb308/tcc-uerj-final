-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('pending', 'generating', 'complete', 'error');

-- CreateTable
CREATE TABLE "reports" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "ReportStatus" NOT NULL DEFAULT 'pending',
    "artist" TEXT NOT NULL,
    "trackTitle" TEXT NOT NULL,
    "targetLanguage" TEXT NOT NULL,
    "artifactData" TEXT NOT NULL,
    "albumCover" JSONB,
    "reportData" JSONB,
    "chatHistory" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);
