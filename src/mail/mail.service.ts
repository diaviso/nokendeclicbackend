import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

/**
 * Envoi d'e-mails via nodemailer directement.
 *
 * `@nestjs-modules/mailer` a été retiré : il n'était utilisé que pour
 * `sendMail({ to, subject, html })` — aucun adaptateur de template n'était
 * configuré — mais il tirait mjml, nunjucks, handlebars et liquidjs. Ces
 * moteurs, jamais exécutés ici, portaient les deux vulnérabilités critiques du
 * backend, et le conflit de version entre nunjucks (chokidar ^3) et l'arbre
 * résolu (chokidar 4) rendait `npm ci` impossible en environnement de build.
 */
/** Le texte saisi ne doit jamais être interprété comme du HTML. */
function echapper(texte: string): string {
  return texte
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter;
  private readonly from: string;

  constructor(private readonly configService: ConfigService) {
    const port = Number(this.configService.get<string>('MAIL_PORT') ?? 465);

    this.transporter = nodemailer.createTransport({
      host: this.configService.get<string>('MAIL_HOST'),
      port,
      // Le port 465 impose TLS implicite ; 587 passe par STARTTLS.
      secure: port === 465,
      auth: {
        user: this.configService.get<string>('MAIL_USER'),
        pass: this.configService.get<string>('MAIL_PASS'),
      },
    });

    this.from =
      this.configService.get<string>('MAIL_FROM') ??
      this.configService.get<string>('MAIL_USER') ??
      'no-reply@nokendeclic.com';
  }

  private async sendMail(options: {
    to: string;
    subject: string;
    html: string;
  }): Promise<void> {
    await this.transporter.sendMail({ from: this.from, ...options });
  }

  /** Gabarit sobre des envois groupés : annonces et invitations. */
  private gabarit(contenu: string, pied: string): string {
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:'Segoe UI',Tahoma,Verdana,sans-serif;background:#f4f4f5;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 16px;"><tr><td align="center">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;overflow:hidden;">
<tr><td style="background:#0072CE;padding:20px 28px;color:#ffffff;font-size:20px;font-weight:bold;">Noken</td></tr>
<tr><td style="padding:28px;color:#1f2937;font-size:15px;line-height:1.6;">${contenu}</td></tr>
<tr><td style="padding:18px 28px;background:#f9fafb;border-top:1px solid #e5e7eb;color:#6b7280;font-size:12px;line-height:1.6;">${pied}</td></tr>
</table></td></tr></table></body></html>`;
  }

  private bouton(libelle: string, lien: string): string {
    return `<p style="text-align:center;margin:26px 0 8px;"><a href="${echapper(lien)}" style="display:inline-block;background:#0072CE;color:#ffffff;text-decoration:none;padding:13px 28px;border-radius:8px;font-weight:bold;">${echapper(libelle)}</a></p>`;
  }

  /** Annonce de l'administration. Le texte saisi est échappé, jamais interprété. */
  async sendAnnonce(params: {
    to: string;
    titre: string;
    message: string;
    lien?: string | null;
    lienDesabonnement: string;
  }) {
    const corps = echapper(params.message).replace(/\r?\n/g, '<br>');
    await this.transporter.sendMail({
      from: this.from,
      to: params.to,
      subject: params.titre,
      headers: { 'List-Unsubscribe': `<${params.lienDesabonnement}>` },
      html: this.gabarit(
        `<h2 style="margin:0 0 14px;font-size:20px;">${echapper(params.titre)}</h2><p style="margin:0;">${corps}</p>` +
          (params.lien ? this.bouton('En savoir plus', params.lien) : ''),
        `Vous recevez ce message parce que vous avez un compte sur Noken.<br><a href="${echapper(params.lienDesabonnement)}" style="color:#6b7280;">Ne plus recevoir les annonces par e-mail</a>`,
      ),
    });
  }

  /** Invitation à activer un compte créé par l'administration. */
  async sendInvitation(params: {
    to: string;
    prenom?: string | null;
    lien: string;
  }) {
    const salutation = params.prenom
      ? `Bonjour ${echapper(params.prenom)},`
      : 'Bonjour,';
    await this.sendMail({
      to: params.to,
      subject: 'Votre compte Noken vous attend',
      html: this.gabarit(
        `<p style="margin:0 0 14px;">${salutation}</p>
<p style="margin:0 0 14px;">La structure Declic vous a inscrit(e) sur <strong>Noken</strong>, la plateforme des offres d'emploi, formations et bourses au Sénégal.</p>
<p style="margin:0;">Pour accéder à votre compte, choisissez votre mot de passe. Vous pourrez ensuite vérifier vos informations, les corriger ou demander la suppression du compte.</p>` +
          this.bouton('Activer mon compte', params.lien) +
          `<p style="margin:14px 0 0;color:#6b7280;font-size:13px;">Ce lien est valable 7 jours.</p>`,
        `Vous ne souhaitez pas de compte ? Ignorez simplement ce message : il restera inactif. Pour le faire supprimer, écrivez à l'équipe Noken.`,
      ),
    });
  }

  async sendTestEmail(to: string) {
    await this.sendMail({
      to,
      subject: '✅ Test email NestJS',
      html: `
        <h2>Test réussi 🎉</h2>
        <p>Ton application NestJS en local envoie des emails.</p>
        <p><b>Port :</b> localhost:3000</p>
      `,
    });
  }

  async sendPasswordResetEmail(to: string, resetLink: string) {
    await this.sendMail({
      to,
      subject: '🔑 Réinitialisation de votre mot de passe Noken',
      html: `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
        </head>
        <body style="margin: 0; padding: 0; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f4f4f5;">
          <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f4f4f5; padding: 40px 20px;">
            <tr>
              <td align="center">
                <table width="100%" max-width="500" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 16px; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1); overflow: hidden;">
                  <!-- Header -->
                  <tr>
                    <td style="background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%); padding: 30px; text-align: center;">
                      <h1 style="color: #ffffff; margin: 0; font-size: 28px; font-weight: bold;">
                        🔑 Noken
                      </h1>
                      <p style="color: rgba(255,255,255,0.9); margin: 8px 0 0 0; font-size: 14px;">
                        Réinitialisation de mot de passe
                      </p>
                    </td>
                  </tr>
                  
                  <!-- Content -->
                  <tr>
                    <td style="padding: 40px 30px;">
                      <h2 style="color: #1f2937; margin: 0 0 16px 0; font-size: 22px; text-align: center;">
                        Mot de passe oublié ?
                      </h2>
                      <p style="color: #6b7280; margin: 0 0 30px 0; font-size: 16px; line-height: 1.6; text-align: center;">
                        Pas de panique ! Cliquez sur le bouton ci-dessous pour créer un nouveau mot de passe.
                      </p>
                      
                      <!-- Button -->
                      <div style="text-align: center; margin-bottom: 30px;">
                        <a href="${resetLink}" style="display: inline-block; background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%); color: #ffffff; text-decoration: none; padding: 16px 40px; border-radius: 8px; font-weight: bold; font-size: 16px;">
                          Réinitialiser mon mot de passe
                        </a>
                      </div>
                      
                      <p style="color: #9ca3af; margin: 0 0 16px 0; font-size: 14px; text-align: center;">
                        Ou copiez ce lien dans votre navigateur :
                      </p>
                      <p style="color: #6b7280; margin: 0; font-size: 12px; text-align: center; word-break: break-all; background-color: #f3f4f6; padding: 12px; border-radius: 8px;">
                        ${resetLink}
                      </p>
                      
                      <p style="color: #9ca3af; margin: 24px 0 0 0; font-size: 14px; text-align: center;">
                        ⏱️ Ce lien expire dans <strong>1 heure</strong>
                      </p>
                    </td>
                  </tr>
                  
                  <!-- Footer -->
                  <tr>
                    <td style="background-color: #f9fafb; padding: 24px 30px; border-top: 1px solid #e5e7eb;">
                      <p style="color: #9ca3af; margin: 0; font-size: 12px; text-align: center; line-height: 1.6;">
                        Si vous n'avez pas demandé cette réinitialisation, ignorez cet email.<br>
                        Votre mot de passe restera inchangé.<br>
                        © 2024 Noken - Made with ❤️ in Casamance
                      </p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </body>
        </html>
      `,
    });
  }

  async sendVerificationCode(to: string, code: string) {
    await this.sendMail({
      to,
      subject: '🔐 Votre code de vérification Noken',
      html: `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
        </head>
        <body style="margin: 0; padding: 0; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f4f4f5;">
          <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f4f4f5; padding: 40px 20px;">
            <tr>
              <td align="center">
                <table width="100%" max-width="500" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 16px; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1); overflow: hidden;">
                  <!-- Header -->
                  <tr>
                    <td style="background: linear-gradient(135deg, #10b981 0%, #059669 100%); padding: 30px; text-align: center;">
                      <h1 style="color: #ffffff; margin: 0; font-size: 28px; font-weight: bold;">
                        🌟 Noken
                      </h1>
                      <p style="color: rgba(255,255,255,0.9); margin: 8px 0 0 0; font-size: 14px;">
                        Votre plateforme carrière en Casamance
                      </p>
                    </td>
                  </tr>
                  
                  <!-- Content -->
                  <tr>
                    <td style="padding: 40px 30px;">
                      <h2 style="color: #1f2937; margin: 0 0 16px 0; font-size: 22px; text-align: center;">
                        Vérification de votre email
                      </h2>
                      <p style="color: #6b7280; margin: 0 0 30px 0; font-size: 16px; line-height: 1.6; text-align: center;">
                        Utilisez le code ci-dessous pour vérifier votre adresse email et activer votre compte Noken.
                      </p>
                      
                      <!-- Code Box -->
                      <div style="background: linear-gradient(135deg, #f0fdf4 0%, #ecfdf5 100%); border: 2px dashed #10b981; border-radius: 12px; padding: 24px; text-align: center; margin-bottom: 30px;">
                        <p style="color: #6b7280; margin: 0 0 8px 0; font-size: 14px; text-transform: uppercase; letter-spacing: 1px;">
                          Votre code de vérification
                        </p>
                        <p style="color: #059669; margin: 0; font-size: 36px; font-weight: bold; letter-spacing: 8px; font-family: 'Courier New', monospace;">
                          ${code}
                        </p>
                      </div>
                      
                      <p style="color: #9ca3af; margin: 0; font-size: 14px; text-align: center;">
                        ⏱️ Ce code expire dans <strong>15 minutes</strong>
                      </p>
                    </td>
                  </tr>
                  
                  <!-- Footer -->
                  <tr>
                    <td style="background-color: #f9fafb; padding: 24px 30px; border-top: 1px solid #e5e7eb;">
                      <p style="color: #9ca3af; margin: 0; font-size: 12px; text-align: center; line-height: 1.6;">
                        Si vous n'avez pas demandé ce code, ignorez simplement cet email.<br>
                        © 2024 Noken - Made with ❤️ in Casamance
                      </p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </body>
        </html>
      `,
    });
  }
}
