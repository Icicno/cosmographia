-- CreateEnum
CREATE TYPE "ContentType" AS ENUM ('article', 'external', 'repo', 'tool');

-- CreateEnum
CREATE TYPE "ContentStatus" AS ENUM ('draft', 'published');

-- CreateEnum
CREATE TYPE "ContentVisibility" AS ENUM ('public_full', 'public_summary', 'admin_only');

-- CreateEnum
CREATE TYPE "ContentLanguage" AS ENUM ('zh', 'en');

-- CreateTable
CREATE TABLE "cosmic_contents" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(160) NOT NULL,
    "celestial_id" VARCHAR(64) NOT NULL,
    "parent_id" UUID,
    "type" "ContentType" NOT NULL,
    "subtype" VARCHAR(32),
    "status" "ContentStatus" NOT NULL DEFAULT 'draft',
    "visibility" "ContentVisibility" NOT NULL DEFAULT 'public_full',
    "language" "ContentLanguage" NOT NULL DEFAULT 'zh',
    "title" VARCHAR(255) NOT NULL,
    "summary" TEXT,
    "content_zh" TEXT,
    "content_en" TEXT,
    "source_url" TEXT,
    "source_name" VARCHAR(128),
    "favicon_url" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "fetched_at" TIMESTAMPTZ(6),
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "cosmic_contents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cosmic_contents_slug_key" ON "cosmic_contents"("slug");

-- CreateIndex
CREATE INDEX "cosmic_contents_celestial_id_status_deleted_at_idx" ON "cosmic_contents"("celestial_id", "status", "deleted_at");

-- CreateIndex
CREATE INDEX "cosmic_contents_type_status_deleted_at_idx" ON "cosmic_contents"("type", "status", "deleted_at");

-- CreateIndex
CREATE INDEX "cosmic_contents_pinned_sort_order_idx" ON "cosmic_contents"("pinned", "sort_order");

-- AddForeignKey
ALTER TABLE "cosmic_contents" ADD CONSTRAINT "cosmic_contents_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "cosmic_contents"("id") ON DELETE SET NULL ON UPDATE CASCADE;
