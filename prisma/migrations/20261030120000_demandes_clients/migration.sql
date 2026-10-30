-- AlterTable
ALTER TABLE "User" ADD COLUMN     "accepteAnnoncesEmail" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "importeLe" TIMESTAMP(3),
ADD COLUMN     "invitationEnvoyeeLe" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ConsultationOffre" (
    "id" SERIAL NOT NULL,
    "offreId" INTEGER NOT NULL,
    "userId" INTEGER,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsultationOffre_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Annonce" (
    "id" SERIAL NOT NULL,
    "titre" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "lien" TEXT,
    "filtres" JSONB NOT NULL DEFAULT '{}',
    "avecEmail" BOOLEAN NOT NULL DEFAULT false,
    "destinataires" INTEGER NOT NULL DEFAULT 0,
    "emailsPrevus" INTEGER NOT NULL DEFAULT 0,
    "emailsEnvoyes" INTEGER NOT NULL DEFAULT 0,
    "emailsEchecs" INTEGER NOT NULL DEFAULT 0,
    "statut" TEXT NOT NULL DEFAULT 'TERMINEE',
    "auteurId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "termineeLe" TIMESTAMP(3),

    CONSTRAINT "Annonce_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ConsultationOffre_offreId_date_idx" ON "ConsultationOffre"("offreId", "date");

-- CreateIndex
CREATE INDEX "ConsultationOffre_offreId_userId_date_idx" ON "ConsultationOffre"("offreId", "userId", "date");

-- CreateIndex
CREATE INDEX "ConsultationOffre_userId_idx" ON "ConsultationOffre"("userId");

-- CreateIndex
CREATE INDEX "ConsultationOffre_date_idx" ON "ConsultationOffre"("date");

-- CreateIndex
CREATE INDEX "Annonce_createdAt_idx" ON "Annonce"("createdAt");

-- AddForeignKey
ALTER TABLE "ConsultationOffre" ADD CONSTRAINT "ConsultationOffre_offreId_fkey" FOREIGN KEY ("offreId") REFERENCES "Offre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsultationOffre" ADD CONSTRAINT "ConsultationOffre_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Annonce" ADD CONSTRAINT "Annonce_auteurId_fkey" FOREIGN KEY ("auteurId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

