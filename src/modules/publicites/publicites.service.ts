import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { OrdrePublicitesDto, PubliciteDto } from './dto/publicite.dto';

/** Champs exposés aux membres : ni compteurs ni dates de gestion. */
const VUE_PUBLIQUE = {
  id: true,
  titre: true,
  texte: true,
  annonceur: true,
  imageUrl: true,
  lien: true,
  libelleBouton: true,
  teinte: true,
} as const;

@Injectable()
export class PublicitesService {
  constructor(private prisma: PrismaService) {}

  /* --------------------------------------------------------------- Public */

  /**
   * Diapos à montrer maintenant : actives et dans leur fenêtre de diffusion.
   * La date est celle de la requête, pas celle du démarrage du serveur.
   */
  async enDiffusion() {
    const maintenant = new Date();
    return this.prisma.publicite.findMany({
      where: {
        estActive: true,
        AND: [
          { OR: [{ debut: null }, { debut: { lte: maintenant } }] },
          { OR: [{ fin: null }, { fin: { gte: maintenant } }] },
        ],
      },
      orderBy: [{ ordre: 'asc' }, { id: 'desc' }],
      take: 10,
      select: VUE_PUBLIQUE,
    });
  }

  /** Compte une vue ou un clic ; une annonce disparue est simplement ignorée. */
  async compter(id: number, champ: 'vues' | 'clics') {
    await this.prisma.publicite.updateMany({
      where: { id },
      data: { [champ]: { increment: 1 } },
    });
    return { ok: true };
  }

  /* -------------------------------------------------------- Administration */

  async listerPourAdministration() {
    return this.prisma.publicite.findMany({
      orderBy: [{ ordre: 'asc' }, { id: 'desc' }],
    });
  }

  async creer(dto: PubliciteDto) {
    // Une nouvelle annonce passe en fin de diaporama.
    const derniere = await this.prisma.publicite.aggregate({
      _max: { ordre: true },
    });
    return this.prisma.publicite.create({
      data: { ...this.donnees(dto), ordre: (derniere._max.ordre ?? 0) + 1 },
    });
  }

  async modifier(id: number, dto: PubliciteDto) {
    await this.verifier(id);
    return this.prisma.publicite.update({
      where: { id },
      data: this.donnees(dto),
    });
  }

  async basculer(id: number, estActive: boolean) {
    await this.verifier(id);
    return this.prisma.publicite.update({ where: { id }, data: { estActive } });
  }

  async supprimer(id: number) {
    const publicite = await this.verifier(id);
    await this.prisma.publicite.delete({ where: { id } });
    return publicite;
  }

  async definirImage(id: number, imageUrl: string | null) {
    const avant = await this.verifier(id);
    const apres = await this.prisma.publicite.update({
      where: { id },
      data: { imageUrl },
    });
    return { avant, apres };
  }

  async reordonner(dto: OrdrePublicitesDto) {
    const ids = [...new Set(dto.ids)];
    await this.prisma.$transaction(
      ids.map((id, rang) =>
        this.prisma.publicite.updateMany({
          where: { id },
          data: { ordre: rang + 1 },
        }),
      ),
    );
    return this.listerPourAdministration();
  }

  /** Champs vidés côté console : `null` efface la valeur enregistrée. */
  private donnees(dto: PubliciteDto) {
    const texte = (valeur?: string) => (valeur?.trim() ? valeur.trim() : null);
    const debut = dto.debut ? new Date(dto.debut) : null;
    const fin = dto.fin ? new Date(dto.fin) : null;
    if (debut && fin && fin < debut) {
      throw new BadRequestException('La fin de diffusion précède son début');
    }
    return {
      titre: dto.titre.trim(),
      texte: texte(dto.texte),
      annonceur: texte(dto.annonceur),
      lien: texte(dto.lien),
      libelleBouton: texte(dto.libelleBouton),
      ...(dto.teinte ? { teinte: dto.teinte } : {}),
      ...(dto.estActive !== undefined ? { estActive: dto.estActive } : {}),
      debut,
      fin,
    };
  }

  private async verifier(id: number) {
    const publicite = await this.prisma.publicite.findUnique({ where: { id } });
    if (!publicite) throw new NotFoundException('Annonce introuvable');
    return publicite;
  }
}
