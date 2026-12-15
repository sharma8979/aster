ALTER TABLE "users"
  ADD COLUMN "twoFactorEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "twoFactorSecret" TEXT,
  ADD COLUMN "twoFactorLastStep" INTEGER,
  ADD COLUMN "twoFactorRecovery" TEXT[] DEFAULT ARRAY[]::TEXT[];
