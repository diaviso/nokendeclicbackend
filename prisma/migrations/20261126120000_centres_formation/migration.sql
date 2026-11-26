-- CreateTable
CREATE TABLE "CentreFormation" (
    "id" SERIAL NOT NULL,
    "nom" TEXT NOT NULL,
    "logoUrl" TEXT,
    "description" TEXT,
    "domaines" TEXT,
    "adresse" TEXT,
    "ville" TEXT,
    "region" TEXT,
    "telephone" TEXT,
    "emailContact" TEXT,
    "siteWeb" TEXT,
    "estPublie" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CentreFormation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_FormationsCentre" (
    "A" INTEGER NOT NULL,
    "B" INTEGER NOT NULL,

    CONSTRAINT "_FormationsCentre_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "CentreFormation_estPublie_nom_idx" ON "CentreFormation"("estPublie", "nom");

-- CreateIndex
CREATE INDEX "_FormationsCentre_B_index" ON "_FormationsCentre"("B");

-- AddForeignKey
ALTER TABLE "_FormationsCentre" ADD CONSTRAINT "_FormationsCentre_A_fkey" FOREIGN KEY ("A") REFERENCES "CentreFormation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_FormationsCentre" ADD CONSTRAINT "_FormationsCentre_B_fkey" FOREIGN KEY ("B") REFERENCES "Offre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

