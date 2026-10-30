import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Quota quotidien des envois groupés.
 *
 * Les e-mails partent d'un compte Gmail, limité à environ 500 destinataires par
 * jour : le dépasser fait bloquer le compte, et avec lui les codes de
 * vérification et les réinitialisations de mot de passe. On s'arrête donc avant
 * (400 par défaut, `MAIL_QUOTA_JOUR`), en laissant de la marge à ces messages
 * indispensables.
 */
@Injectable()
export class QuotaEmailsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /** Pause entre deux e-mails : un envoi en rafale passe pour du spam. */
  readonly pauseMs = 1500;

  get limite(): number {
    const valeur = Number(this.config.get<string>('MAIL_QUOTA_JOUR'));
    return Number.isInteger(valeur) && valeur > 0 ? valeur : 400;
  }

  async restantAujourdhui(): Promise<number> {
    const debut = new Date();
    debut.setHours(0, 0, 0, 0);
    const [annonces, invitations] = await Promise.all([
      this.prisma.annonce.aggregate({
        where: { createdAt: { gte: debut } },
        _sum: { emailsEnvoyes: true },
      }),
      this.prisma.user.count({
        where: { invitationEnvoyeeLe: { gte: debut } },
      }),
    ]);
    return Math.max(
      0,
      this.limite - (annonces._sum.emailsEnvoyes ?? 0) - invitations,
    );
  }

  pause(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, this.pauseMs));
  }
}
