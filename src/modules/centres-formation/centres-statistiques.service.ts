import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Prisma } from '../../generated/prisma';
import { PrismaService } from '../../prisma/prisma.service';

const JOUR = 86_400_000;
/** Une même personne n'est recomptée qu'après ce délai, comme pour les offres. */
const DELAI_RECOMPTAGE = 30 * 60 * 1000;
/** Durée de conservation annoncée dans la politique de confidentialité. */
const MOIS_CONSERVATION = 24;
const MOIS_AFFICHES = 12;

/** Robots d'indexation et d'aperçu de lien qui exécutent le JavaScript. */
const ROBOTS =
  /bot|crawl|spider|slurp|headless|lighthouse|facebookexternalhit|whatsapp|preview/i;

/**
 * Une personne = un compte, ou à défaut un navigateur. Les consultations d'un
 * compte supprimé restent comptées, sans entrer dans les visiteurs uniques.
 */
const PERSONNE = Prisma.sql`COALESCE('u' || c."userId", 'v' || c."visiteur")`;

export interface VisiteurCentre {
  user?: { id: number; role: string } | null;
  visiteur?: string;
  navigateur?: string;
}

/**
 * Visibilité des centres de formation.
 *
 * Tout ce qui sort d'ici est agrégé : un centre apprend combien de personnes
 * lisent sa fiche, jamais lesquelles.
 */
@Injectable()
export class CentresStatistiquesService implements OnApplicationBootstrap {
  private readonly journal = new Logger(CentresStatistiquesService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Efface au démarrage ce qui dépasse la durée de conservation. */
  onApplicationBootstrap() {
    const limite = new Date();
    limite.setMonth(limite.getMonth() - MOIS_CONSERVATION);
    this.prisma.consultationCentre
      .deleteMany({ where: { date: { lt: limite } } })
      .then(({ count }) => {
        if (count)
          this.journal.log(`${count} consultation(s) de centre effacée(s)`);
      })
      .catch(() => undefined);
  }

  /**
   * Compte une consultation. L'administration, les gestionnaires du centre et
   * les robots sont écartés : ils gonfleraient des chiffres destinés aux
   * centres et aux partenaires financiers.
   */
  async consigner(centreId: number, qui: VisiteurCentre) {
    const { user, visiteur, navigateur } = qui;
    if (!user && !visiteur) return { comptee: false };
    if (!navigateur || ROBOTS.test(navigateur)) return { comptee: false };
    if (user?.role === 'ADMIN') return { comptee: false };

    const centre = await this.prisma.centreFormation.findFirst({
      where: { id: centreId, estPublie: true },
      select: {
        gestionnaires: { where: { id: user?.id ?? 0 }, select: { id: true } },
      },
    });
    if (!centre || centre.gestionnaires.length) return { comptee: false };

    const identite = user
      ? { userId: user.id, visiteur: null }
      : { userId: null, visiteur };
    const recente = await this.prisma.consultationCentre.findFirst({
      where: {
        centreId,
        ...identite,
        date: { gte: new Date(Date.now() - DELAI_RECOMPTAGE) },
      },
      select: { id: true },
    });
    if (recente) return { comptee: false };

    await this.prisma.consultationCentre.create({
      data: { centreId, ...identite },
    });
    return { comptee: true };
  }

  /** Chiffres d'un centre : totaux, mois en cours et douze derniers mois. */
  async duCentre(centreId: number) {
    const [bilan, parMois, catalogues, suiviDepuis] = await Promise.all([
      this.prisma.$queryRaw<
        {
          total: number;
          uniques: number;
          membres: number;
          moisEnCours: number;
          uniquesMois: number;
          moisPrecedent: number;
          derniere: Date | null;
        }[]
      >`
        SELECT COUNT(*)::int AS "total",
               COUNT(DISTINCT ${PERSONNE})::int AS "uniques",
               COUNT(DISTINCT c."userId")::int AS "membres",
               COUNT(*) FILTER (WHERE c."date" >= date_trunc('month', now() AT TIME ZONE 'UTC'))::int AS "moisEnCours",
               COUNT(DISTINCT ${PERSONNE}) FILTER (WHERE c."date" >= date_trunc('month', now() AT TIME ZONE 'UTC'))::int AS "uniquesMois",
               COUNT(*) FILTER (
                 WHERE c."date" >= date_trunc('month', now() AT TIME ZONE 'UTC') - interval '1 month'
                   AND c."date" < date_trunc('month', now() AT TIME ZONE 'UTC')
               )::int AS "moisPrecedent",
               MAX(c."date") AS "derniere"
        FROM "ConsultationCentre" c
        WHERE c."centreId" = ${centreId}`,
      this.parMois(centreId),
      this.prisma.catalogueCentre.aggregate({
        where: { centreId, statut: 'PUBLIEE' },
        _count: true,
        _sum: { ouvertures: true },
      }),
      this.suiviDepuis(),
    ]);

    return {
      ...bilan[0],
      parMois,
      catalogues: {
        publies: catalogues._count,
        ouvertures: catalogues._sum.ouvertures ?? 0,
      },
      suiviDepuis,
    };
  }

  /** Consultations et visiteurs uniques de chaque mois, mois vides compris. */
  async parMois(centreId?: number) {
    const cible = centreId
      ? Prisma.sql`AND c."centreId" = ${centreId}`
      : Prisma.empty;
    return this.prisma.$queryRaw<
      { mois: string; consultations: number; uniques: number }[]
    >`
      SELECT to_char(m, 'YYYY-MM') AS "mois",
             COUNT(c."id")::int AS "consultations",
             COUNT(DISTINCT ${PERSONNE})::int AS "uniques"
      FROM generate_series(
        date_trunc('month', now() AT TIME ZONE 'UTC') - make_interval(months => ${MOIS_AFFICHES - 1}::int),
        date_trunc('month', now() AT TIME ZONE 'UTC'),
        interval '1 month'
      ) AS m
      LEFT JOIN "ConsultationCentre" c
        ON c."date" >= m AND c."date" < m + interval '1 month' ${cible}
      GROUP BY m
      ORDER BY m`;
  }

  /** Tableau comparatif de tous les centres, réservé à l'administration. */
  async tous(jours: number) {
    const debut = jours > 0 ? new Date(Date.now() - jours * JOUR) : null;
    const periode = debut ? Prisma.sql`AND c."date" >= ${debut}` : Prisma.empty;
    const [centres, ensemble, parMois, suiviDepuis] = await Promise.all([
      this.prisma.$queryRaw<
        {
          id: number;
          nom: string;
          ville: string | null;
          departement: string | null;
          estPublie: boolean;
          consultations: number;
          uniques: number;
          derniere: Date | null;
          catalogues: number;
          ouvertures: number;
        }[]
      >`
        SELECT f."id", f."nom", f."ville", f."departement", f."estPublie",
               COUNT(c."id")::int AS "consultations",
               COUNT(DISTINCT ${PERSONNE})::int AS "uniques",
               MAX(c."date") AS "derniere",
               (SELECT COUNT(*)::int FROM "CatalogueCentre" k
                 WHERE k."centreId" = f."id" AND k."statut" = 'PUBLIEE') AS "catalogues",
               (SELECT COALESCE(SUM(k."ouvertures"), 0)::int FROM "CatalogueCentre" k
                 WHERE k."centreId" = f."id" AND k."statut" = 'PUBLIEE') AS "ouvertures"
        FROM "CentreFormation" f
        LEFT JOIN "ConsultationCentre" c ON c."centreId" = f."id" ${periode}
        GROUP BY f."id"
        ORDER BY COUNT(c."id") DESC, f."nom"`,
      this.prisma.$queryRaw<{ consultations: number; uniques: number }[]>`
        SELECT COUNT(*)::int AS "consultations",
               COUNT(DISTINCT ${PERSONNE})::int AS "uniques"
        FROM "ConsultationCentre" c
        WHERE true ${periode}`,
      this.parMois(),
      this.suiviDepuis(),
    ]);
    return { centres, bilan: { ...ensemble[0], suiviDepuis }, parMois };
  }

  /** Première consultation enregistrée : rien n'est mesuré avant. */
  private async suiviDepuis() {
    const { _min } = await this.prisma.consultationCentre.aggregate({
      _min: { date: true },
    });
    return _min.date;
  }
}
