import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';
import { Prisma } from '../../generated/prisma';
import { MailService } from '../../mail/mail.service';
import { QuotaEmailsService } from '../../mail/quota-emails.service';
import { PrismaService } from '../../prisma/prisma.service';
import { PushService } from '../notifications/push.service';
import type { EnvoyerAnnonceDto, FiltresAnnonceDto } from './dto';

/**
 * Bornes des tranches : les mêmes que la page Statistiques.
 *
 * Le handicap n'est volontairement pas un critère de ciblage : c'est une donnée
 * de santé, déclarée pour le suivi statistique seulement.
 */
const BORNES: Record<string, [number, number]> = {
  '0-17': [0, 17],
  '18-25': [18, 25],
  '26-35': [26, 35],
  '36-45': [36, 45],
  '46-55': [46, 55],
  '56-65': [56, 65],
  '65+': [66, 130],
};

function ilYA(annees: number): Date {
  const d = new Date();
  d.setFullYear(d.getFullYear() - annees);
  return d;
}

@Injectable()
export class AnnoncesService implements OnApplicationBootstrap {
  private readonly journal = new Logger(AnnoncesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
    private readonly mail: MailService,
    private readonly quota: QuotaEmailsService,
    private readonly config: ConfigService,
  ) {}

  /** Un envoi resté « en cours » a été coupé par un redémarrage. */
  onApplicationBootstrap() {
    this.prisma.annonce
      .updateMany({
        where: { statut: 'EN_COURS' },
        data: { statut: 'INTERROMPUE', termineeLe: new Date() },
      })
      .catch(() => undefined);
  }

  /**
   * Public visé. Comptes actifs uniquement, et jamais un compte importé que la
   * personne n'a pas encore activé : elle n'a pas accepté les CGU, et ne pourrait
   * de toute façon pas lire la notification.
   */
  private audience(filtres: FiltresAnnonceDto): Prisma.UserWhereInput {
    const et: Prisma.UserWhereInput[] = [
      { isActive: true },
      {
        OR: [
          { importeLe: null },
          { password: { not: null } },
          { googleId: { not: null } },
        ],
      },
    ];
    if (filtres.roles?.length)
      et.push({ role: { in: filtres.roles as never } });
    if (filtres.regions?.length) et.push({ region: { in: filtres.regions } });
    if (filtres.departements?.length)
      et.push({ departement: { in: filtres.departements } });
    if (filtres.statuts?.length)
      et.push({ statutProfessionnel: { in: filtres.statuts as never } });
    if (filtres.sexes?.length)
      et.push({ sexe: { in: filtres.sexes as never } });
    if (filtres.tranchesAge?.length) {
      et.push({
        OR: filtres.tranchesAge.map((tranche) => {
          const bornes = BORNES[tranche];
          if (!bornes) return { dateNaissance: null };
          // Avoir entre a et b ans : être né après (b+1) ans en arrière, et au
          // plus tard il y a a ans.
          return {
            dateNaissance: { gt: ilYA(bornes[1] + 1), lte: ilYA(bornes[0]) },
          };
        }),
      });
    }
    return { AND: et };
  }

  /** E-mails possibles : adresse vérifiée, et pas de désabonnement. */
  private avecEmail(where: Prisma.UserWhereInput): Prisma.UserWhereInput {
    return {
      AND: [
        where,
        {
          accepteAnnoncesEmail: true,
          OR: [{ isEmailVerified: true }, { isGoogleLogin: true }],
        },
      ],
    };
  }

  async apercu(filtres: FiltresAnnonceDto) {
    const where = this.audience(filtres);
    const [destinataires, emails, appareils, quotaEmails] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.count({ where: this.avecEmail(where) }),
      this.prisma.user.count({
        where: { AND: [where, { pushSubscriptions: { some: {} } }] },
      }),
      this.quota.restantAujourdhui(),
    ]);
    return { destinataires, emails, appareils, quotaEmails };
  }

  async options() {
    const lignes = await this.prisma.user.findMany({
      where: { departement: { not: null } },
      distinct: ['region', 'departement'],
      select: { region: true, departement: true },
      orderBy: { departement: 'asc' },
    });
    return {
      departements: lignes,
      quotaEmails: await this.quota.restantAujourdhui(),
      quotaLimite: this.quota.limite,
    };
  }

  async historique() {
    const annonces = await this.prisma.annonce.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        auteur: { select: { firstName: true, lastName: true, username: true } },
      },
    });
    return annonces.map(({ auteur, ...annonce }) => ({
      ...annonce,
      auteur: auteur
        ? [auteur.firstName, auteur.lastName].filter(Boolean).join(' ') ||
          auteur.username
        : null,
    }));
  }

  async envoyer(adminId: number, dto: EnvoyerAnnonceDto) {
    const filtres = dto.filtres ?? {};
    const where = this.audience(filtres);
    const titre = dto.titre.trim();
    const message = dto.message.trim();
    const lien = dto.lien?.trim() || null;

    const personnes = await this.prisma.user.findMany({
      where,
      select: { id: true },
    });
    const ids = personnes.map((personne) => personne.id);

    const courriels = dto.avecEmail
      ? await this.prisma.user.findMany({
          where: this.avecEmail(where),
          select: { id: true, email: true },
        })
      : [];

    const annonce = await this.prisma.annonce.create({
      data: {
        titre,
        message,
        lien,
        filtres: filtres as object,
        avecEmail: Boolean(dto.avecEmail),
        destinataires: ids.length,
        emailsPrevus: courriels.length,
        statut: courriels.length ? 'EN_COURS' : 'TERMINEE',
        termineeLe: courriels.length ? null : new Date(),
        auteurId: adminId,
      },
    });

    await this.prisma.notification.createMany({
      data: ids.map((userId) => ({
        userId,
        type: 'SYSTEM' as const,
        title: titre,
        message,
        link: lien,
      })),
    });

    void this.push
      .envoyerAPlusieurs(ids, {
        titre,
        corps: message.length > 180 ? `${message.slice(0, 177)}…` : message,
        lien: lien ?? undefined,
        groupe: `annonce-${annonce.id}`,
      })
      .catch(() => undefined);

    // Les e-mails partent en arrière-plan, étalés : l'administrateur n'attend pas.
    if (courriels.length) void this.envoyerEmails(annonce.id, courriels, dto);

    this.journal.log(
      `Annonce ${annonce.id} par l'administrateur ${adminId} : ${ids.length} destinataire(s), ${courriels.length} e-mail(s)`,
    );
    return annonce;
  }

  private async envoyerEmails(
    annonceId: number,
    courriels: { id: number; email: string }[],
    dto: EnvoyerAnnonceDto,
  ) {
    let envoyes = 0;
    let echecs = 0;
    let coupe = false;
    let derniereErreur: string | null = null;
    const site = this.site();
    const lien = dto.lien?.startsWith('/') ? `${site}${dto.lien}` : dto.lien;

    for (const personne of courriels) {
      if ((await this.quota.restantAujourdhui()) <= 0) {
        coupe = true;
        break;
      }
      try {
        await this.mail.sendAnnonce({
          to: personne.email,
          titre: dto.titre.trim(),
          message: dto.message.trim(),
          lien,
          lienDesabonnement: this.lienDesabonnement(personne.id),
        });
        envoyes += 1;
      } catch (erreur) {
        echecs += 1;
        const cause = expliquerEchec(erreur);
        derniereErreur = cause.message;
        this.journal.warn(
          `Annonce ${annonceId} : échec d'envoi (${erreur instanceof Error ? erreur.message : 'inconnu'})`,
        );
        // Identifiants refusés ou envois suspendus par Gmail : les adresses
        // suivantes échoueraient toutes pour la même raison. On s'arrête net
        // au lieu de brûler le quota du jour sur des tentatives vaines.
        if (cause.bloquant) coupe = true;
      }
      await this.prisma.annonce
        .update({
          where: { id: annonceId },
          data: { emailsEnvoyes: envoyes, emailsEchecs: echecs, derniereErreur },
        })
        .catch(() => undefined);
      if (coupe) break;
      await this.quota.pause();
    }

    await this.prisma.annonce
      .update({
        where: { id: annonceId },
        data: {
          statut: coupe ? 'INTERROMPUE' : 'TERMINEE',
          termineeLe: new Date(),
        },
      })
      .catch(() => undefined);
  }

  /* -------------------------------------------------------- désabonnement */

  private site(): string {
    return (this.config.get<string>('frontend.url') ?? '').replace(/\/+$/, '');
  }

  private signature(userId: number): string {
    const secret = this.config.get<string>('jwt.secret') ?? '';
    return createHmac('sha256', secret)
      .update(`desabonnement:${userId}`)
      .digest('hex');
  }

  private lienDesabonnement(userId: number): string {
    const api = (
      this.config.get<string>('API_PUBLIC_URL') ??
      this.config.get<string>('API_URL') ??
      'https://nokendeclicbackend-production.up.railway.app'
    ).replace(/\/+$/, '');
    return `${api}/api/annonces/desabonnement?u=${userId}&t=${this.signature(userId)}`;
  }

  async desabonner(userId: number, jeton: string, reabonner: boolean) {
    const attendu = Buffer.from(
      Number.isInteger(userId) ? this.signature(userId) : '',
    );
    const recu = Buffer.from(jeton ?? '');
    if (
      !attendu.length ||
      attendu.length !== recu.length ||
      !timingSafeEqual(attendu, recu)
    ) {
      return this.page(
        'Lien invalide',
        'Ce lien de désabonnement est invalide.',
      );
    }
    await this.prisma.user.updateMany({
      where: { id: userId },
      data: { accepteAnnoncesEmail: reabonner },
    });
    const bascule = `?u=${userId}&t=${jeton}${reabonner ? '' : '&action=reabonner'}`;
    return reabonner
      ? this.page(
          'Réabonnement enregistré',
          'Vous recevrez de nouveau les annonces de Noken par e-mail.',
          bascule,
          'Me désabonner',
        )
      : this.page(
          'Désabonnement enregistré',
          'Vous ne recevrez plus les annonces de Noken par e-mail. Les messages liés à la sécurité de votre compte restent envoyés.',
          bascule,
          'Annuler et me réabonner',
        );
  }

  private page(titre: string, texte: string, lien?: string, libelle?: string) {
    return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${titre} · Noken</title></head>
<body style="margin:0;font-family:'Segoe UI',Tahoma,Verdana,sans-serif;background:#f4f4f5;color:#1f2937;">
<main style="max-width:460px;margin:12vh auto;background:#fff;border-radius:14px;padding:32px;text-align:center;">
<h1 style="font-size:20px;margin:0 0 12px;">${titre}</h1><p style="margin:0 0 20px;line-height:1.6;">${texte}</p>
${lien ? `<p><a href="${lien}" style="color:#0072CE;">${libelle}</a></p>` : ''}
<p><a href="${this.site()}" style="color:#6b7280;font-size:14px;">Aller sur Noken</a></p>
</main></body></html>`;
  }
}

/**
 * Traduit une erreur SMTP en phrase lisible dans la console, et dit s'il est
 * inutile de poursuivre l'envoi.
 */
function expliquerEchec(erreur: unknown): { message: string; bloquant: boolean } {
  const e = (erreur ?? {}) as { code?: string; responseCode?: number; message?: string };
  if (e.code === 'EAUTH' || e.responseCode === 535) {
    return {
      message:
        "Gmail refuse l'identifiant ou le mot de passe d'application du serveur (variable MAIL_PASS à renouveler).",
      bloquant: true,
    };
  }
  const limite =
    e.responseCode === 421 ||
    e.responseCode === 454 ||
    (e.responseCode === 550 && /limit|quota|rate/i.test(e.message ?? ''));
  if (limite) {
    return {
      message: "Gmail a temporairement suspendu les envois (limite quotidienne atteinte). Réessayez demain.",
      bloquant: true,
    };
  }
  if (e.code === 'ECONNECTION' || e.code === 'ETIMEDOUT' || e.code === 'ESOCKET') {
    return {
      message: 'Le serveur de messagerie est injoignable.',
      bloquant: true,
    };
  }
  if (e.responseCode && e.responseCode >= 550 && e.responseCode < 560) {
    return {
      message: 'Adresse refusée par le destinataire (boîte inexistante ou pleine).',
      bloquant: false,
    };
  }
  return { message: e.message?.slice(0, 300) || 'Erreur inconnue', bloquant: false };
}
