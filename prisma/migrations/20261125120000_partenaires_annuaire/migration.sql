-- AlterTable
ALTER TABLE "Annonce" ADD COLUMN     "derniereErreur" TEXT;

-- AlterTable
ALTER TABLE "EntreprisePartenaire" ADD COLUMN     "typePartenaireId" INTEGER,
ALTER COLUMN "userId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Offre" ADD COLUMN     "partenaireId" INTEGER;

-- AlterTable
ALTER TABLE "Retour" ADD COLUMN     "candidaturesRecues" INTEGER,
ADD COLUMN     "recrutes" INTEGER;

-- CreateTable
CREATE TABLE "TypePartenaire" (
    "id" SERIAL NOT NULL,
    "nom" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TypePartenaire_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TypePartenaire_slug_key" ON "TypePartenaire"("slug");

-- CreateIndex
CREATE INDEX "EntreprisePartenaire_typePartenaireId_idx" ON "EntreprisePartenaire"("typePartenaireId");

-- CreateIndex
CREATE INDEX "Offre_partenaireId_idx" ON "Offre"("partenaireId");

-- AddForeignKey
ALTER TABLE "Offre" ADD CONSTRAINT "Offre_partenaireId_fkey" FOREIGN KEY ("partenaireId") REFERENCES "EntreprisePartenaire"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EntreprisePartenaire" ADD CONSTRAINT "EntreprisePartenaire_typePartenaireId_fkey" FOREIGN KEY ("typePartenaireId") REFERENCES "TypePartenaire"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Les offres déjà déposées par un compte partenaire rejoignent le catalogue de
-- sa structure.
UPDATE "Offre" o
SET "partenaireId" = e."id"
FROM "EntreprisePartenaire" e
WHERE e."userId" = o."auteurId" AND o."partenaireId" IS NULL;
