import {
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma';
import { PrismaService } from '../../prisma/prisma.service';

const JOUR = 86_400_000;
const PAR_PAGE = 30;
/** Durée de conservation annoncée dans la politique de confidentialité. */
const MOIS_CONSERVATION = 24;

@Injectable()
export class ConsultationsService implements OnApplicationBootstrap {
  private readonly journal = new Logger(ConsultationsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Efface au démarrage ce qui dépasse la durée de conservation. */
  onApplicationBootstrap() {
    const limite = new Date();
    limite.setMonth(limite.getMonth() - MOIS_CONSERVATION);
    this.prisma.consultationOffre
      .deleteMany({ where: { date: { lt: limite } } })
      .then(({ count }) => {
        if (count)
          this.journal.log(`${count} consultation(s) expirée(s) effacée(s)`);
      })
      .catch(() => undefined);
  }

  private debut(jours: number): Date | null {
    return jours > 0 ? new Date(Date.now() - jours * JOUR) : null;
  }

  /** Tableau par offre : vues, consultations, personnes uniques, répétitions. */
  async parOffre(filtres: {
    jours: number;
    q?: string;
    page: number;
    tri: 'consultations' | 'recentes';
  }) {
    const debut = this.debut(filtres.jours);
    const surPeriode = debut
      ? Prisma.sql`AND c."date" >= ${debut}`
      : Prisma.empty;
    const recherche = filtres.q
      ? Prisma.sql`AND o."titre" ILIKE ${`%${filtres.q}%`}`
      : Prisma.empty;
    const ordre =
      filtres.tri === 'recentes'
        ? Prisma.sql`MAX(c."date") DESC NULLS LAST, o."id" DESC`
        : Prisma.sql`COUNT(c."id") DESC, o."datePublication" DESC`;

    const lignes = await this.prisma.$queryRaw<
      {
        id: number;
        titre: string;
        entreprise: string | null;
        datePublication: Date;
        vues: number;
        consultations: bigint;
        uniques: bigint;
        derniere: Date | null;
      }[]
    >`
      SELECT o."id", o."titre", o."entreprise", o."datePublication",
             o."viewCount" AS "vues",
             COUNT(c."id") AS "consultations",
             COUNT(DISTINCT c."userId") AS "uniques",
             MAX(c."date") AS "derniere"
      FROM "Offre" o
      LEFT JOIN "ConsultationOffre" c ON c."offreId" = o."id" ${surPeriode}
      WHERE o."statutModeration" = 'PUBLIEE' AND o."estBrouillon" = false ${recherche}
      GROUP BY o."id"
      ORDER BY ${ordre}
      LIMIT ${PAR_PAGE} OFFSET ${(filtres.page - 1) * PAR_PAGE}
    `;

    const whereOffres: Prisma.OffreWhereInput = {
      statutModeration: 'PUBLIEE',
      estBrouillon: false,
      ...(filtres.q
        ? { titre: { contains: filtres.q, mode: 'insensitive' as const } }
        : {}),
    };
    const whereConsultations: Prisma.ConsultationOffreWhereInput = debut
      ? { date: { gte: debut } }
      : {};

    const [totalOffres, totalConsultations, personnes, depuis] =
      await Promise.all([
        this.prisma.offre.count({ where: whereOffres }),
        this.prisma.consultationOffre.count({ where: whereConsultations }),
        this.prisma.consultationOffre.findMany({
          where: { ...whereConsultations, userId: { not: null } },
          distinct: ['userId'],
          select: { userId: true },
        }),
        this.prisma.consultationOffre.aggregate({ _min: { date: true } }),
      ]);

    return {
      bilan: {
        consultations: totalConsultations,
        personnes: personnes.length,
        // Le suivi nominatif ne remonte pas avant sa mise en service.
        suiviDepuis: depuis._min.date,
      },
      elements: lignes.map((ligne) => {
        const consultations = Number(ligne.consultations);
        const uniques = Number(ligne.uniques);
        return {
          ...ligne,
          consultations,
          uniques,
          repetees: Math.max(0, consultations - uniques),
        };
      }),
      total: totalOffres,
      page: filtres.page,
      pages: Math.max(1, Math.ceil(totalOffres / PAR_PAGE)),
    };
  }

  /** Détail d'une offre : chaque personne, et toutes ses dates de consultation. */
  async detail(offreId: number, filtres: { jours: number; page: number }) {
    const offre = await this.prisma.offre.findUnique({
      where: { id: offreId },
      select: {
        id: true,
        titre: true,
        entreprise: true,
        viewCount: true,
        datePublication: true,
      },
    });
    if (!offre) throw new NotFoundException('Offre non trouvée');

    const debut = this.debut(filtres.jours);
    const where: Prisma.ConsultationOffreWhereInput = {
      offreId,
      ...(debut ? { date: { gte: debut } } : {}),
    };
    const surPeriode = debut
      ? Prisma.sql`AND c."date" >= ${debut}`
      : Prisma.empty;

    const [consultations, groupes, anonymes] = await Promise.all([
      this.prisma.consultationOffre.count({ where }),
      this.prisma.consultationOffre.findMany({
        where: { ...where, userId: { not: null } },
        distinct: ['userId'],
        select: { userId: true },
      }),
      this.prisma.consultationOffre.count({
        where: { ...where, userId: null },
      }),
    ]);

    const lignes = await this.prisma.$queryRaw<
      {
        id: number;
        firstName: string | null;
        lastName: string | null;
        username: string;
        email: string;
        telephone: string | null;
        role: string;
        statutProfessionnel: string;
        region: string | null;
        departement: string | null;
        nombre: bigint;
        premiere: Date;
        derniere: Date;
        dates: Date[];
      }[]
    >`
      SELECT u."id", u."firstName", u."lastName", u."username", u."email",
             u."telephone", u."role"::text AS "role",
             u."statutProfessionnel"::text AS "statutProfessionnel",
             u."region", u."departement",
             COUNT(c."id") AS "nombre",
             MIN(c."date") AS "premiere",
             MAX(c."date") AS "derniere",
             ARRAY_AGG(c."date" ORDER BY c."date" DESC) AS "dates"
      FROM "ConsultationOffre" c
      JOIN "User" u ON u."id" = c."userId"
      WHERE c."offreId" = ${offreId} ${surPeriode}
      GROUP BY u."id"
      ORDER BY MAX(c."date") DESC
      LIMIT ${PAR_PAGE} OFFSET ${(filtres.page - 1) * PAR_PAGE}
    `;

    const uniques = groupes.length;
    return {
      offre,
      bilan: {
        vues: offre.viewCount,
        consultations,
        uniques,
        repetees: Math.max(0, consultations - anonymes - uniques),
        comptesSupprimes: anonymes,
      },
      personnes: lignes.map((ligne) => ({
        ...ligne,
        nombre: Number(ligne.nombre),
      })),
      total: uniques,
      page: filtres.page,
      pages: Math.max(1, Math.ceil(uniques / PAR_PAGE)),
    };
  }
}
