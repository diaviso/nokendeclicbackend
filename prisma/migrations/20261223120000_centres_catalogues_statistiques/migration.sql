-- AlterTable
ALTER TABLE "User" ADD COLUMN     "centreGereId" INTEGER;

-- AlterTable
ALTER TABLE "CentreFormation" ADD COLUMN     "accepteSansDiplome" BOOLEAN,
ADD COLUMN     "code" TEXT,
ADD COLUMN     "conditionsAdmission" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "contactAccepte" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "contactFonction" TEXT,
ADD COLUMN     "contactNom" TEXT,
ADD COLUMN     "departement" TEXT,
ADD COLUMN     "diplomes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "duree" TEXT,
ADD COLUMN     "filieres" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "latitude" DOUBLE PRECISION,
ADD COLUMN     "longitude" DOUBLE PRECISION,
ADD COLUMN     "milieu" TEXT,
ADD COLUMN     "niveauxEntree" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "positionApproximative" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "regimes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "sigle" TEXT,
ADD COLUMN     "statut" TEXT,
ADD COLUMN     "typeEtablissement" TEXT,
ADD COLUMN     "typesFormation" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "CatalogueCentre" (
    "id" SERIAL NOT NULL,
    "centreId" INTEGER NOT NULL,
    "titre" TEXT NOT NULL,
    "description" TEXT,
    "url" TEXT NOT NULL,
    "nomFichier" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "taille" INTEGER NOT NULL,
    "statut" "StatutModeration" NOT NULL DEFAULT 'EN_ATTENTE',
    "motifRefus" TEXT,
    "dateModeration" TIMESTAMP(3),
    "modereParId" INTEGER,
    "ouvertures" INTEGER NOT NULL DEFAULT 0,
    "deposeParId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CatalogueCentre_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsultationCentre" (
    "id" SERIAL NOT NULL,
    "centreId" INTEGER NOT NULL,
    "userId" INTEGER,
    "visiteur" TEXT,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsultationCentre_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CatalogueCentre_centreId_statut_idx" ON "CatalogueCentre"("centreId", "statut");

-- CreateIndex
CREATE INDEX "CatalogueCentre_statut_createdAt_idx" ON "CatalogueCentre"("statut", "createdAt");

-- CreateIndex
CREATE INDEX "ConsultationCentre_centreId_date_idx" ON "ConsultationCentre"("centreId", "date");

-- CreateIndex
CREATE INDEX "ConsultationCentre_userId_idx" ON "ConsultationCentre"("userId");

-- CreateIndex
CREATE INDEX "ConsultationCentre_date_idx" ON "ConsultationCentre"("date");

-- CreateIndex
CREATE INDEX "User_centreGereId_idx" ON "User"("centreGereId");

-- CreateIndex
CREATE UNIQUE INDEX "CentreFormation_code_key" ON "CentreFormation"("code");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_centreGereId_fkey" FOREIGN KEY ("centreGereId") REFERENCES "CentreFormation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogueCentre" ADD CONSTRAINT "CatalogueCentre_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "CentreFormation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogueCentre" ADD CONSTRAINT "CatalogueCentre_modereParId_fkey" FOREIGN KEY ("modereParId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogueCentre" ADD CONSTRAINT "CatalogueCentre_deposeParId_fkey" FOREIGN KEY ("deposeParId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsultationCentre" ADD CONSTRAINT "ConsultationCentre_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "CentreFormation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsultationCentre" ADD CONSTRAINT "ConsultationCentre_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

