-- AlterTable
ALTER TABLE "purchases" ADD COLUMN     "planId" TEXT,
ALTER COLUMN "seriesId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN     "planId" TEXT,
ADD COLUMN     "purchaseId" TEXT,
ALTER COLUMN "endsAt" DROP NOT NULL;

-- CreateTable
CREATE TABLE "access_plans" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "pricePaise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "durationDays" INTEGER,
    "features" TEXT[],
    "highlight" BOOLEAN NOT NULL DEFAULT false,
    "status" "PublishStatus" NOT NULL DEFAULT 'DRAFT',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "access_plans_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "access_plans_slug_key" ON "access_plans"("slug");

-- CreateIndex
CREATE INDEX "access_plans_status_sortOrder_idx" ON "access_plans"("status", "sortOrder");

-- CreateIndex
CREATE INDEX "purchases_planId_idx" ON "purchases"("planId");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_purchaseId_key" ON "subscriptions"("purchaseId");

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_planId_fkey" FOREIGN KEY ("planId") REFERENCES "access_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_planId_fkey" FOREIGN KEY ("planId") REFERENCES "access_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "purchases"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- A purchase buys either one test series or an All-Access plan, never both and never neither.
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_exactly_one_target" CHECK (("seriesId" IS NOT NULL) <> ("planId" IS NOT NULL));
