import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { StorageService } from '../storage/storage.service';
import { CATALOGUE_PUBLIC } from './catalogues.service';
import {
  champsManquants,
  FicheControlee,
  nomComparable,
  telephoneComparable,
  TOTAL_OBLIGATOIRES,
} from './fiche.util';
import {
  CentreFormationDto,
  CentresFiltreDto,
  FormationsDuCentreDto,
  GestionnairesDuCentreDto,
} from './dto/centre-formation.dto';

/** Code du type d'offre qu'un centre peut dispenser. */
export const CODE_FORMATION = 'FORMATION';

/**
 * Formations visibles du public. Une fonction : la date doit être celle de la
 * requête, pas celle du démarrage du serveur.
 */
function formationsPubliees() {
  return {
    statutModeration: 'PUBLIEE' as const,
    estBrouillon: false,
    typeOffre: { code: CODE_FORMATION },
    OR: [
      { datePublicationPrevue: null },
      { datePublicationPrevue: { lte: new Date() } },
    ],
  };
}

/**
 * Jamais servi au public : le nom du contact est réservé aux membres connectés
 * (voir `contact`), et le code n'a de sens que pour l'enquête.
 */
const CHAMPS_INTERNES = {
  code: true,
  contactNom: true,
  contactFonction: true,
  contactAccepte: true,
} as const;

const POUR_ADMINISTRATION = {
  formations: {
    select: { id: true, titre: true },
    orderBy: { titre: 'asc' as const },
  },
  gestionnaires: {
    select: {
      id: true,
      username: true,
      email: true,
      firstName: true,
      lastName: true,
      role: true,
    },
    orderBy: { id: 'asc' as const },
  },
  _count: { select: { catalogues: true, consultations: true } },
} satisfies Prisma.CentreFormationInclude;

/** Ajoute à la fiche ce qu'il reste à renseigner. */
function avecCompletude<T extends FicheControlee>(centre: T) {
  return {
    ...centre,
    manquants: champsManquants(centre),
    totalObligatoires: TOTAL_OBLIGATOIRES,
  };
}

@Injectable()
export class CentresFormationService {
  constructor(
    private prisma: PrismaService,
    private storage: StorageService,
    private notifications: NotificationsService,
  ) {}

  /* --------------------------------------------------------------- Public */

  async lister(filtre: CentresFiltreDto) {
    const recherche = filtre.search?.trim();
    return this.prisma.centreFormation.findMany({
      where: {
        estPublie: true,
        ...(filtre.region
          ? { region: { equals: filtre.region, mode: 'insensitive' as const } }
          : {}),
        ...(recherche
          ? {
              OR: [
                { nom: { contains: recherche, mode: 'insensitive' as const } },
                {
                  domaines: {
                    contains: recherche,
                    mode: 'insensitive' as const,
                  },
                },
                {
                  ville: { contains: recherche, mode: 'insensitive' as const },
                },
                {
                  adresse: {
                    contains: recherche,
                    mode: 'insensitive' as const,
                  },
                },
                {
                  sigle: { contains: recherche, mode: 'insensitive' as const },
                },
                {
                  departement: {
                    contains: recherche,
                    mode: 'insensitive' as const,
                  },
                },
              ],
            }
          : {}),
      },
      orderBy: { nom: 'asc' },
      take: Math.min(filtre.limit ?? 200, 200),
      omit: CHAMPS_INTERNES,
      include: {
        _count: {
          select: {
            formations: { where: formationsPubliees() },
            catalogues: { where: { statut: 'PUBLIEE' } },
          },
        },
      },
    });
  }

  async fichePublique(id: number) {
    const centre = await this.prisma.centreFormation.findFirst({
      where: { id, estPublie: true },
      omit: CHAMPS_INTERNES,
      include: {
        catalogues: {
          where: { statut: 'PUBLIEE' },
          orderBy: { dateModeration: 'desc' },
          select: CATALOGUE_PUBLIC,
        },
        formations: {
          where: formationsPubliees(),
          orderBy: { datePublication: 'desc' },
          take: 60,
          select: {
            id: true,
            titre: true,
            slug: true,
            imageUrl: true,
            localisation: true,
            entreprise: true,
            dateLimite: true,
            datePublication: true,
          },
        },
      },
    });
    if (!centre) throw new NotFoundException('Centre de formation introuvable');
    return centre;
  }

  /**
   * Personne à contacter, pour un membre connecté. `null` si elle n'a pas
   * accepté d'être recontactée.
   */
  async contact(id: number) {
    const centre = await this.prisma.centreFormation.findFirst({
      where: { id, estPublie: true },
      select: { contactNom: true, contactFonction: true, contactAccepte: true },
    });
    if (!centre) throw new NotFoundException('Centre de formation introuvable');
    return {
      contact:
        centre.contactAccepte && centre.contactNom
          ? { nom: centre.contactNom, fonction: centre.contactFonction }
          : null,
    };
  }

  /* ----------------------------------------------------- Espace du centre */

  /** Centre géré par ce compte, ou `null` : c'est le compte qui le désigne. */
  async idDuCentreGere(userId: number) {
    const compte = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { centreGereId: true },
    });
    return compte?.centreGereId ?? null;
  }

  async centreGere(userId: number) {
    const id = await this.idDuCentreGere(userId);
    if (!id) return null;
    const centre = await this.prisma.centreFormation.findUnique({
      where: { id },
      include: {
        catalogues: { orderBy: { createdAt: 'desc' } },
        _count: { select: { formations: { where: formationsPubliees() } } },
      },
    });
    return centre && avecCompletude(centre);
  }

  /* -------------------------------------------------------- Administration */

  async listerPourAdministration() {
    const centres = await this.prisma.centreFormation.findMany({
      orderBy: { nom: 'asc' },
      include: POUR_ADMINISTRATION,
    });
    return centres.map(avecCompletude);
  }

  async creer(dto: CentreFormationDto) {
    // Publié par défaut en base : l'absence de réponse vaut publication.
    if (dto.estPublie !== false) this.exigerFicheComplete(dto);
    await this.refuserDoublon(dto);
    return avecCompletude(
      await this.prisma.centreFormation.create({
        data: dto,
        include: POUR_ADMINISTRATION,
      }),
    );
  }

  /**
   * Un centre déjà en ligne reste modifiable même incomplet : l'exigence porte
   * sur la mise en ligne, elle ne doit pas empêcher de corriger un téléphone.
   */
  async modifier(id: number, dto: CentreFormationDto) {
    const avant = await this.prisma.centreFormation.findUnique({
      where: { id },
    });
    if (!avant) throw new NotFoundException('Centre de formation introuvable');
    if (dto.estPublie && !avant.estPublie) {
      const fournis = Object.fromEntries(
        Object.entries(dto).filter(([, valeur]) => valeur !== undefined),
      );
      this.exigerFicheComplete({ ...avant, ...fournis });
    }
    return avecCompletude(
      await this.prisma.centreFormation.update({
        where: { id },
        data: dto,
        include: POUR_ADMINISTRATION,
      }),
    );
  }

  /**
   * Refuse un centre déjà référencé : même nom, à la casse, aux accents et à
   * la ponctuation près, ou même téléphone.
   */
  private async refuserDoublon(dto: CentreFormationDto) {
    const nom = nomComparable(dto.nom);
    const telephone = telephoneComparable(dto.telephone);
    const centres = await this.prisma.centreFormation.findMany({
      select: { nom: true, telephone: true },
    });
    const existant = centres.find(
      (c) =>
        nomComparable(c.nom) === nom ||
        (telephone && telephoneComparable(c.telephone) === telephone),
    );
    if (existant) {
      throw new ConflictException(
        `« ${existant.nom} » est déjà référencé avec ce nom ou ce téléphone : complétez sa fiche plutôt que d'en créer une seconde.`,
      );
    }
  }

  private exigerFicheComplete(fiche: FicheControlee) {
    const manquants = champsManquants(fiche);
    if (manquants.length) {
      throw new BadRequestException(
        `Pour mettre ce centre en ligne, il manque : ${manquants.join(', ')}. Vous pouvez l'enregistrer masqué en attendant.`,
      );
    }
  }

  /** Supprime le centre ; ses formations restent, simplement détachées. */
  async supprimer(id: number) {
    await this.verifier(id);
    const catalogues = await this.prisma.catalogueCentre.findMany({
      where: { centreId: id },
      select: { url: true },
    });
    await this.prisma.centreFormation.delete({ where: { id } });
    // Après la suppression en base : un fichier orphelin gêne moins qu'une
    // fiche qui pointe vers un fichier disparu.
    await Promise.all(catalogues.map(({ url }) => this.storage.delete(url)));
    return { ok: true };
  }

  /**
   * Remplace la liste des comptes qui gèrent le centre. Seul un compte
   * partenaire convient, et un compte ne gère qu'un centre à la fois.
   */
  async definirGestionnaires(id: number, dto: GestionnairesDuCentreDto) {
    const centre = await this.prisma.centreFormation.findUnique({
      where: { id },
      select: { nom: true, gestionnaires: { select: { id: true } } },
    });
    if (!centre) throw new NotFoundException('Centre de formation introuvable');

    const ids = [...new Set(dto.userIds)];
    const comptes = await this.prisma.user.findMany({
      where: { id: { in: ids }, role: 'PARTENAIRE' },
      select: {
        username: true,
        centreGere: { select: { id: true, nom: true } },
      },
    });
    if (comptes.length !== ids.length) {
      throw new BadRequestException(
        'Seul un compte partenaire peut gérer un centre : donnez-lui d’abord ce rôle.',
      );
    }
    const occupe = comptes.find((c) => c.centreGere && c.centreGere.id !== id);
    if (occupe) {
      throw new BadRequestException(
        `${occupe.username} gère déjà « ${occupe.centreGere!.nom} ».`,
      );
    }

    const misAJour = await this.prisma.centreFormation.update({
      where: { id },
      data: { gestionnaires: { set: ids.map((userId) => ({ id: userId })) } },
      include: POUR_ADMINISTRATION,
    });

    const avant = new Set(centre.gestionnaires.map((g) => g.id));
    await Promise.all(
      ids
        .filter((userId) => !avant.has(userId))
        .map((userId) =>
          this.notifications.createNotification(
            userId,
            'SYSTEM',
            'Votre espace centre est ouvert',
            `Vous gérez désormais « ${centre.nom} » : déposez vos catalogues et suivez la visibilité de votre fiche.`,
            '/partenaire/centre',
          ),
        ),
    );
    return avecCompletude(misAJour);
  }

  async definirLogo(id: number, logoUrl: string | null) {
    await this.verifier(id);
    return avecCompletude(
      await this.prisma.centreFormation.update({
        where: { id },
        data: { logoUrl },
        include: POUR_ADMINISTRATION,
      }),
    );
  }

  /** Remplace la liste des formations dispensées par le centre. */
  async definirFormations(id: number, dto: FormationsDuCentreDto) {
    await this.verifier(id);
    const ids = [...new Set(dto.offreIds)];
    await this.verifierFormations(ids);
    return avecCompletude(
      await this.prisma.centreFormation.update({
        where: { id },
        data: { formations: { set: ids.map((offreId) => ({ id: offreId })) } },
        include: POUR_ADMINISTRATION,
      }),
    );
  }

  /** Refuse toute offre inexistante ou qui n'est pas une formation. */
  async verifierFormations(offreIds: number[]) {
    if (!offreIds.length) return;
    const trouvees = await this.prisma.offre.count({
      where: { id: { in: offreIds }, typeOffre: { code: CODE_FORMATION } },
    });
    if (trouvees !== offreIds.length) {
      throw new BadRequestException(
        'Seules des offres de formation peuvent être rattachées à un centre',
      );
    }
  }

  private async verifier(id: number) {
    const existe = await this.prisma.centreFormation.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existe) throw new NotFoundException('Centre de formation introuvable');
  }
}
