import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CentreFormationDto,
  CentresFiltreDto,
  FormationsDuCentreDto,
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

const FORMATIONS_ADMIN = {
  select: { id: true, titre: true },
  orderBy: { titre: 'asc' as const },
};

@Injectable()
export class CentresFormationService {
  constructor(private prisma: PrismaService) {}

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
                { domaines: { contains: recherche, mode: 'insensitive' as const } },
                { ville: { contains: recherche, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      },
      orderBy: { nom: 'asc' },
      take: Math.min(filtre.limit ?? 200, 200),
      include: {
        _count: { select: { formations: { where: formationsPubliees() } } },
      },
    });
  }

  async fichePublique(id: number) {
    const centre = await this.prisma.centreFormation.findFirst({
      where: { id, estPublie: true },
      include: {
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

  /* -------------------------------------------------------- Administration */

  async listerPourAdministration() {
    return this.prisma.centreFormation.findMany({
      orderBy: { nom: 'asc' },
      include: { formations: FORMATIONS_ADMIN },
    });
  }

  async creer(dto: CentreFormationDto) {
    return this.prisma.centreFormation.create({
      data: dto,
      include: { formations: FORMATIONS_ADMIN },
    });
  }

  async modifier(id: number, dto: CentreFormationDto) {
    await this.verifier(id);
    return this.prisma.centreFormation.update({
      where: { id },
      data: dto,
      include: { formations: FORMATIONS_ADMIN },
    });
  }

  /** Supprime le centre ; ses formations restent, simplement détachées. */
  async supprimer(id: number) {
    await this.verifier(id);
    await this.prisma.centreFormation.delete({ where: { id } });
    return { ok: true };
  }

  async definirLogo(id: number, logoUrl: string | null) {
    await this.verifier(id);
    return this.prisma.centreFormation.update({
      where: { id },
      data: { logoUrl },
      include: { formations: FORMATIONS_ADMIN },
    });
  }

  /** Remplace la liste des formations dispensées par le centre. */
  async definirFormations(id: number, dto: FormationsDuCentreDto) {
    await this.verifier(id);
    const ids = [...new Set(dto.offreIds)];
    await this.verifierFormations(ids);
    return this.prisma.centreFormation.update({
      where: { id },
      data: { formations: { set: ids.map((offreId) => ({ id: offreId })) } },
      include: { formations: FORMATIONS_ADMIN },
    });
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
