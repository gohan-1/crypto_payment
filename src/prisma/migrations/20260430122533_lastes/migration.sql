-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "callbackToken" TEXT,
ADD COLUMN     "providerName" TEXT NOT NULL DEFAULT 'coingate';

-- CreateIndex
CREATE INDEX "payments_providerName_idx" ON "payments"("providerName");
