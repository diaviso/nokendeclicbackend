-- CreateTable
CREATE TABLE "Publicite" (
    "id" SERIAL NOT NULL,
    "titre" TEXT NOT NULL,
    "texte" TEXT,
    "annonceur" TEXT,
    "imageUrl" TEXT,
    "lien" TEXT,
    "libelleBouton" TEXT,
    "teinte" TEXT NOT NULL DEFAULT 'bleu',
    "estActive" BOOLEAN NOT NULL DEFAULT true,
    "debut" TIMESTAMP(3),
    "fin" TIMESTAMP(3),
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "vues" INTEGER NOT NULL DEFAULT 0,
    "clics" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Publicite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Publicite_estActive_ordre_idx" ON "Publicite"("estActive", "ordre");
