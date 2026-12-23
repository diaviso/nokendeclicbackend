import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, StatutModeration } from '../../generated/prisma';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { StorageService } from '../storage/storage.service';
import { CatalogueDto, DecisionCatalogueDto } from './dto/centre-formation.dto';
import { TAILLE_MAX_CATALOGUE, typeCatalogue } from './fichier-catalogue.util';

/** Au-delà, la fiche devient illisible : mieux vaut remplacer qu'empiler. */
const MAX_PAR_CENTRE = 20;

/** Ce que le public voit d'un catalogue : ni statut, ni motif, ni auteur. */
export const CATALOGUE_PUBLIC = {
  id: true,
  titre: true,
  description: true,
  url: true,
  nomFichier: true,
  type: true,
  taille: true,
  dateModeration: true,
} satisfies Prisma.CatalogueCentreSelect;

const PERSONNE = {
  select: { id: true, username: true, firstName: true, lastName: true },
};

const POUR_ADMINISTRATION = {
  centre: { select: { id: true, nom: true, logoUrl: true, estPublie: true } },
  deposePar: PERSONNE,
  moderePar: PERSONNE,
} satisfies Prisma.CatalogueCentreInclude;

/** Catalogues et brochures des centres : dépôt, relecture, diffusion. */
@Injectable()
export class CataloguesService {
  constructor(
    private prisma: PrismaService,
    private storage: StorageService,
    private notifications: NotificationsService,
  ) {}

  async duCentre(centreId: number) {
    return this.prisma.catalogueCentre.findMany({
      where: { centreId },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Dépôt par l'administration : publié d'emblée. Dépôt par le centre : en
   * attente, avec une notification à l'administration.
   */
  async deposer(
    centreId: number,
    auteurId: number,
    dto: CatalogueDto,
    fichier: Express.Multer.File | undefined,
    parAdministration: boolean,
  ) {
    const centre = await this.prisma.centreFormation.findUnique({
      where: { id: centreId },
      select: { nom: true, _count: { select: { catalogues: true } } },
    });
    if (!centre) throw new NotFoundException('Centre de formation introuvable');
    if (centre._count.catalogues >= MAX_PAR_CENTRE) {
      throw new BadRequestException(
        `Ce centre a déjà ${MAX_PAR_CENTRE} catalogues : supprimez-en un ancien d'abord.`,
      );
    }
    if (!fichier) throw new BadRequestException('Aucun fichier fourni');

    const catalogue = await this.prisma.catalogueCentre.create({
      data: {
        centreId,
        deposeParId: auteurId,
        titre: dto.titre.trim(),
        description: dto.description?.trim() || null,
        ...(await this.enregistrerFichier(fichier)),
        ...(parAdministration
          ? {
              statut: StatutModeration.PUBLIEE,
              modereParId: auteurId,
              dateModeration: new Date(),
            }
          : {}),
      },
    });
    if (!parAdministration) {
      await this.prevenirAdministration(catalogue.titre, centre.nom);
    }
    return catalogue;
  }

  /**
   * Corrige un catalogue du centre. Il repasse toujours en relecture : sans
   * cela, un document validé pourrait être remplacé par n'importe quel autre.
   */
  async corriger(
    id: number,
    centreId: number,
    dto: CatalogueDto,
    fichier?: Express.Multer.File,
  ) {
    const avant = await this.trouver(id, centreId);
    const remplacant = fichier ? await this.enregistrerFichier(fichier) : {};
    const catalogue = await this.prisma.catalogueCentre.update({
      where: { id },
      data: {
        titre: dto.titre.trim(),
        description: dto.description?.trim() || null,
        ...remplacant,
        statut: StatutModeration.EN_ATTENTE,
        motifRefus: null,
        dateModeration: null,
        modereParId: null,
      },
      include: { centre: { select: { nom: true } } },
    });
    if (fichier) await this.storage.delete(avant.url);
    await this.prevenirAdministration(catalogue.titre, catalogue.centre.nom);
    return catalogue;
  }

  /** `centreId` fourni : le catalogue doit appartenir à ce centre. */
  async supprimer(id: number, centreId?: number) {
    const catalogue = await this.trouver(id, centreId);
    await this.prisma.catalogueCentre.delete({ where: { id } });
    await this.storage.delete(catalogue.url);
    return { ok: true };
  }

  /* -------------------------------------------------------- Administration */

  /** Les dépôts en attente d'abord, les plus anciens en tête. */
  async lister(statut?: StatutModeration) {
    return this.prisma.catalogueCentre.findMany({
      where: statut ? { statut } : {},
      orderBy:
        statut === 'EN_ATTENTE' ? { updatedAt: 'asc' } : { updatedAt: 'desc' },
      include: POUR_ADMINISTRATION,
      take: 300,
    });
  }

  async moderer(id: number, dto: DecisionCatalogueDto, moderateurId: number) {
    const avant = await this.trouver(id);
    const motif = dto.motif?.trim();
    if (dto.statut === 'REFUSEE' && !motif) {
      throw new BadRequestException(
        'Un refus doit être motivé : le centre ne peut pas corriger sans savoir quoi.',
      );
    }

    const catalogue = await this.prisma.catalogueCentre.update({
      where: { id },
      data: {
        statut: dto.statut,
        motifRefus: dto.statut === 'REFUSEE' ? motif : null,
        dateModeration: new Date(),
        modereParId: moderateurId,
      },
      include: POUR_ADMINISTRATION,
    });

    if (avant.statut !== dto.statut) {
      const gestionnaires = await this.prisma.user.findMany({
        where: { centreGereId: catalogue.centreId, role: 'PARTENAIRE' },
        select: { id: true },
      });
      const publie = dto.statut === 'PUBLIEE';
      await Promise.all(
        gestionnaires.map(({ id: userId }) =>
          this.notifications.createNotification(
            userId,
            'SYSTEM',
            publie ? 'Catalogue publié' : 'Catalogue à corriger',
            publie
              ? `« ${catalogue.titre} » est en ligne sur la fiche de votre centre.`
              : `« ${catalogue.titre} » n'a pas été publié : ${motif}`,
            '/partenaire/centre',
          ),
        ),
      );
    }
    return catalogue;
  }

  /* --------------------------------------------------------------- Public */

  /** Compte une ouverture, si le document est bien en ligne. */
  async compterOuverture(id: number) {
    await this.prisma.catalogueCentre.updateMany({
      where: { id, statut: 'PUBLIEE', centre: { estPublie: true } },
      data: { ouvertures: { increment: 1 } },
    });
    return { ok: true };
  }

  /* --------------------------------------------------------------- Outils */

  private async trouver(id: number, centreId?: number) {
    const catalogue = await this.prisma.catalogueCentre.findFirst({
      where: { id, ...(centreId ? { centreId } : {}) },
    });
    if (!catalogue) throw new NotFoundException('Catalogue introuvable');
    return catalogue;
  }

  private async enregistrerFichier(fichier: Express.Multer.File) {
    if (fichier.size > TAILLE_MAX_CATALOGUE) {
      throw new BadRequestException('Fichier trop lourd : 15 Mo au maximum.');
    }
    const type = typeCatalogue(fichier);
    if (!type) {
      throw new BadRequestException(
        'Fichier refusé : seuls les PDF, les documents Word (.doc, .docx) et les images (JPG, PNG, WebP) sont acceptés.',
      );
    }
    const stocke = await this.storage.upload(
      { ...fichier, mimetype: type },
      'catalogues',
    );
    return {
      url: stocke.url,
      nomFichier: stocke.originalName,
      type,
      taille: stocke.size,
    };
  }

  private prevenirAdministration(titre: string, centre: string) {
    return this.notifications.createNotificationForAdmins(
      'SYSTEM',
      'Catalogue à valider',
      `« ${titre} », déposé par ${centre}, attend votre validation.`,
      '/admin/catalogues',
    );
  }
}
