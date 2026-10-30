import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';
import { Workbook, type Cell, type Worksheet } from 'exceljs';
import { MailService } from '../../mail/mail.service';
import { QuotaEmailsService } from '../../mail/quota-emails.service';
import { PrismaService } from '../../prisma/prisma.service';

const MAX_LIGNES = 5000;
const VALIDITE_INVITATION = 7 * 86_400_000;

/** Découpage administratif : le même que les formulaires de la plateforme. */
const REGIONS: Record<string, string[]> = {
  Dakar: ['Dakar', 'Guédiawaye', 'Keur Massar', 'Pikine', 'Rufisque'],
  Diourbel: ['Bambey', 'Diourbel', 'Mbacké'],
  Fatick: ['Fatick', 'Foundiougne', 'Gossas'],
  Kaffrine: ['Birkelane', 'Kaffrine', 'Koungheul', 'Malem-Hodar'],
  Kaolack: ['Guinguinéo', 'Kaolack', 'Nioro du Rip'],
  Kédougou: ['Kédougou', 'Salémata', 'Saraya'],
  Kolda: ['Kolda', 'Médina Yoro Foulah', 'Vélingara'],
  Louga: ['Kébémer', 'Linguère', 'Louga'],
  Matam: ['Kanel', 'Matam', 'Ranérou'],
  'Saint-Louis': ['Dagana', 'Podor', 'Saint-Louis'],
  Sédhiou: ['Bounkiling', 'Goudomp', 'Sédhiou'],
  Tambacounda: ['Bakel', 'Goudiry', 'Koumpentoum', 'Tambacounda'],
  Thiès: ['Mbour', 'Thiès', 'Tivaouane'],
  Ziguinchor: ['Bignona', 'Oussouye', 'Ziguinchor'],
};

const MOIS: Record<string, number> = {
  janvier: 0,
  jan: 0,
  fevrier: 1,
  fev: 1,
  mars: 2,
  avril: 3,
  avr: 3,
  mai: 4,
  juin: 5,
  juillet: 6,
  juil: 6,
  aout: 7,
  septembre: 8,
  sept: 8,
  sep: 8,
  octobre: 9,
  oct: 9,
  novembre: 10,
  nov: 10,
  decembre: 11,
  dec: 11,
};

const STATUTS: Record<string, string> = {
  'non precise': 'NON_PRECISE',
  'en recherche': 'EN_RECHERCHE',
  'en recherche d emploi': 'EN_RECHERCHE',
  'recherche d emploi': 'EN_RECHERCHE',
  'demandeur d emploi': 'EN_RECHERCHE',
  'en poste': 'EN_POSTE',
  salarie: 'EN_POSTE',
  salariee: 'EN_POSTE',
  employe: 'EN_POSTE',
  employee: 'EN_POSTE',
  etudiant: 'ETUDIANT',
  etudiante: 'ETUDIANT',
  eleve: 'ETUDIANT',
  freelance: 'FREELANCE',
  independant: 'FREELANCE',
  independante: 'FREELANCE',
  entrepreneur: 'FREELANCE',
  entrepreneure: 'FREELANCE',
  'sans emploi': 'CHOMAGE',
  chomage: 'CHOMAGE',
  chomeur: 'CHOMAGE',
  chomeuse: 'CHOMAGE',
  'en reconversion': 'RECONVERSION',
  reconversion: 'RECONVERSION',
};

/** Sans accents, en minuscules, ponctuation réduite à des espaces. */
function normaliser(texte: string): string {
  return texte
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const ENTETES: Record<string, string> = {
  prenom: 'prenom',
  prenoms: 'prenom',
  nom: 'nom',
  'nom de famille': 'nom',
  'prenom et nom': 'complet',
  'prenom nom': 'complet',
  'nom et prenom': 'complet',
  'nom prenom': 'complet',
  'nom complet': 'complet',
  telephone: 'telephone',
  tel: 'telephone',
  'numero de telephone': 'telephone',
  contact: 'telephone',
  'e mail': 'email',
  email: 'email',
  mail: 'email',
  courriel: 'email',
  'adresse e mail': 'email',
  'adresse email': 'email',
  'mois et annee d integration': 'integration',
  'mois annee d integration': 'integration',
  'date d integration': 'integration',
  integration: 'integration',
  age: 'age',
  'date de naissance': 'naissance',
  sexe: 'sexe',
  genre: 'sexe',
  statut: 'statut',
  'statut professionnel': 'statut',
  handicap: 'handicap',
  'situation de handicap': 'handicap',
  region: 'region',
  departement: 'departement',
};

export interface LigneImport {
  ligne: number;
  prenom: string;
  nom: string;
  email: string;
  telephone: string | null;
  integration: Date | null;
  age: number | null;
  dateNaissance: Date | null;
  sexe: string;
  statut: string;
  handicap: boolean;
  typeHandicap: string | null;
  region: string | null;
  departement: string | null;
  etat: 'nouveau' | 'deja_inscrit' | 'erreur';
  erreurs: string[];
  avertissements: string[];
}

/** Valeur lisible d'une cellule, quelle que soit sa nature dans Excel. */
function valeur(cell: Cell): string | number | Date | null {
  const v = cell.value as unknown;
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date || typeof v === 'number') return v;
  if (typeof v === 'object') {
    const o = v as {
      text?: unknown;
      result?: unknown;
      richText?: { text: string }[];
    };
    if (o.richText)
      return (
        o.richText
          .map((r) => r.text)
          .join('')
          .trim() || null
      );
    if (typeof o.text === 'string') return o.text.trim() || null;
    if (o.result instanceof Date || typeof o.result === 'number')
      return o.result;
    if (typeof o.result === 'string') return o.result.trim() || null;
    return null;
  }
  return (v as string).toString().trim() || null;
}

function texte(v: string | number | Date | null): string {
  if (v === null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).trim();
}

/** « 03/2025 », « 2025-03 », « mars 2025 », ou une vraie date Excel. */
function lireMois(v: string | number | Date | null): Date | null | undefined {
  if (v === null) return null;
  if (v instanceof Date)
    return new Date(Date.UTC(v.getUTCFullYear(), v.getUTCMonth(), 1));
  const t = normaliser(String(v));
  let m = /^(\d{1,2}) (\d{4})$/.exec(t);
  if (m && +m[1] >= 1 && +m[1] <= 12)
    return new Date(Date.UTC(+m[2], +m[1] - 1, 1));
  m = /^(\d{4}) (\d{1,2})$/.exec(t);
  if (m && +m[2] >= 1 && +m[2] <= 12)
    return new Date(Date.UTC(+m[1], +m[2] - 1, 1));
  m = /^(\d{1,2}) (\d{1,2}) (\d{4})$/.exec(t);
  if (m && +m[2] >= 1 && +m[2] <= 12)
    return new Date(Date.UTC(+m[3], +m[2] - 1, 1));
  m = /^([a-z]+) (\d{4})$/.exec(t);
  if (m && MOIS[m[1]] !== undefined)
    return new Date(Date.UTC(+m[2], MOIS[m[1]], 1));
  return undefined;
}

function lireDate(v: string | number | Date | null): Date | null | undefined {
  if (v === null) return null;
  if (v instanceof Date) return v;
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(String(v).trim());
  if (m) return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v).trim());
  if (iso) return new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3]));
  return undefined;
}

@Injectable()
export class ImportUtilisateursService {
  private readonly journal = new Logger(ImportUtilisateursService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly quota: QuotaEmailsService,
    private readonly config: ConfigService,
  ) {}

  /* ----------------------------------------------------------- modèle --- */

  modele(): Workbook {
    const classeur = new Workbook();
    classeur.creator = 'Noken';
    const feuille = classeur.addWorksheet('Personnes', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    feuille.columns = [
      { header: 'Prénom', width: 18 },
      { header: 'Nom', width: 18 },
      { header: 'Téléphone', width: 16 },
      { header: 'E-mail', width: 30 },
      { header: "Mois et année d'intégration", width: 26 },
      { header: 'Âge', width: 8 },
      { header: 'Sexe', width: 10 },
      { header: 'Statut', width: 18 },
      { header: 'Handicap', width: 12 },
      { header: 'Région', width: 16 },
      { header: 'Département', width: 18 },
    ];
    feuille.getRow(1).eachCell((c) => {
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0072CE' },
      };
    });
    feuille.getColumn(3).numFmt = '@';
    feuille.getColumn(5).numFmt = '@';

    const liste = (valeurs: string[]) => ({
      type: 'list' as const,
      allowBlank: true,
      formulae: [`"${valeurs.join(',')}"`],
    });
    for (let ligne = 2; ligne <= 1000; ligne += 1) {
      feuille.getCell(`G${ligne}`).dataValidation = liste([
        'Femme',
        'Homme',
        'Autre',
      ]);
      feuille.getCell(`H${ligne}`).dataValidation = liste([
        'En recherche',
        'En poste',
        'Étudiant',
        'Freelance',
        'Sans emploi',
        'En reconversion',
      ]);
      feuille.getCell(`I${ligne}`).dataValidation = liste(['Oui', 'Non']);
      feuille.getCell(`J${ligne}`).dataValidation = liste(Object.keys(REGIONS));
    }

    const aide = classeur.addWorksheet('Instructions');
    aide.getColumn(1).width = 28;
    aide.getColumn(2).width = 90;
    const lignes: [string, string][] = [
      [
        'Comment remplir',
        'Une personne par ligne dans la feuille « Personnes ». Ne changez pas les titres des colonnes.',
      ],
      [
        'Obligatoires',
        'Prénom ou nom, et E-mail. Sans e-mail, la personne ne peut ni activer son compte ni se connecter : la ligne est écartée.',
      ],
      [
        'Téléphone',
        "Saisi tel quel, avec l'indicatif si possible (+221 77 123 45 67).",
      ],
      [
        "Mois et année d'intégration",
        "Exemples : 03/2025, mars 2025. Devient la date d'inscription dans les statistiques. Vide : la date de l'import.",
      ],
      [
        'Âge',
        "Un nombre. Comme seul l'âge est connu, une date de naissance approximative est enregistrée, que la personne pourra corriger. Une colonne « Date de naissance » est aussi acceptée.",
      ],
      ['Sexe', 'Femme, Homme ou Autre.'],
      [
        'Statut',
        'En recherche, En poste, Étudiant, Freelance, Sans emploi ou En reconversion.',
      ],
      ['Handicap', 'Oui ou Non. Vide vaut Non.'],
      [
        'Région, Département',
        'Noms officiels du Sénégal (Ziguinchor, Bignona…).',
      ],
      [
        'Déjà inscrits',
        "Une adresse déjà connue de Noken est ignorée : le compte existant n'est jamais modifié.",
      ],
      [
        'Consentement',
        "Les personnes doivent avoir été informées de leur inscription. Le compte reste inactif tant qu'elles ne l'ont pas activé et n'ont pas accepté les conditions d'utilisation.",
      ],
    ];
    for (const [a, b] of lignes) {
      const r = aide.addRow([a, b]);
      r.getCell(1).font = { bold: true };
      r.getCell(1).alignment = { vertical: 'top' };
      r.getCell(2).alignment = { wrapText: true, vertical: 'top' };
    }
    return classeur;
  }

  /* --------------------------------------------------------- lecture ---- */

  private async lireFichier(
    fichier: Express.Multer.File | undefined,
  ): Promise<LigneImport[]> {
    if (!fichier?.buffer?.length) {
      throw new BadRequestException('Aucun fichier fourni');
    }
    const classeur = new Workbook();
    try {
      await classeur.xlsx.load(fichier.buffer as never);
    } catch {
      throw new BadRequestException(
        'Fichier illisible. Enregistrez-le au format Excel .xlsx, ou partez du modèle.',
      );
    }
    const feuille =
      classeur.getWorksheet('Personnes') ??
      classeur.worksheets.find((f) => f.name !== 'Instructions');
    if (!feuille) throw new BadRequestException('Le classeur est vide.');

    const colonnes = this.colonnes(feuille);
    if (
      !colonnes.email ||
      !(colonnes.prenom || colonnes.nom || colonnes.complet)
    ) {
      throw new BadRequestException(
        'Colonnes introuvables : il faut au moins « E-mail » et « Prénom et nom » (ou « Prénom », « Nom ») en première ligne.',
      );
    }

    const lignes: LigneImport[] = [];
    const vus = new Set<string>();
    feuille.eachRow((rang, numero) => {
      if (numero === 1) return;
      if (lignes.length >= MAX_LIGNES) {
        throw new BadRequestException(
          `Trop de lignes : ${MAX_LIGNES} au maximum par fichier.`,
        );
      }
      const lire = (cle: string) =>
        colonnes[cle] ? valeur(rang.getCell(colonnes[cle])) : null;
      const ligne = this.lireLigne(numero, lire, vus);
      if (ligne) lignes.push(ligne);
    });
    if (!lignes.length) {
      throw new BadRequestException('Aucune personne trouvée dans le fichier.');
    }

    const existants = await this.prisma.user.findMany({
      where: { email: { in: lignes.map((l) => l.email).filter(Boolean) } },
      select: { email: true },
    });
    const connus = new Set(existants.map((e) => e.email));
    for (const ligne of lignes) {
      if (ligne.etat === 'nouveau' && connus.has(ligne.email)) {
        ligne.etat = 'deja_inscrit';
      }
    }
    return lignes;
  }

  private colonnes(feuille: Worksheet): Record<string, number> {
    const colonnes: Record<string, number> = {};
    feuille.getRow(1).eachCell((cell, numero) => {
      const cle = ENTETES[normaliser(texte(valeur(cell)))];
      if (cle && !colonnes[cle]) colonnes[cle] = numero;
    });
    return colonnes;
  }

  private lireLigne(
    numero: number,
    lire: (cle: string) => string | number | Date | null,
    vus: Set<string>,
  ): LigneImport | null {
    const erreurs: string[] = [];
    const avertissements: string[] = [];

    let prenom = texte(lire('prenom'));
    let nom = texte(lire('nom'));
    const complet = texte(lire('complet'));
    if (!prenom && !nom && complet) {
      // Au Sénégal comme ailleurs, le nom de famille vient en dernier.
      const mots = complet.split(/\s+/);
      nom = mots.length > 1 ? (mots.pop() as string) : '';
      prenom = mots.join(' ');
    }
    const email = texte(lire('email')).toLowerCase();
    const telephone = texte(lire('telephone')) || null;

    // Ligne entièrement vide (fréquent en bas d'un fichier) : on l'ignore.
    if (!prenom && !nom && !email && !telephone) return null;

    if (!prenom && !nom) erreurs.push('Nom manquant');
    if (!email) erreurs.push('E-mail manquant');
    else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      erreurs.push('E-mail invalide');
    } else if (vus.has(email)) {
      erreurs.push('E-mail en double dans le fichier');
    }
    if (email) vus.add(email);

    const integration = lireMois(lire('integration'));
    if (integration === undefined) erreurs.push("Mois d'intégration illisible");

    let age: number | null = null;
    const ageBrut = lire('age');
    if (ageBrut !== null) {
      age = Number(ageBrut instanceof Date ? NaN : ageBrut);
      if (!Number.isInteger(age) || age < 10 || age > 100) {
        erreurs.push('Âge invalide');
        age = null;
      }
    }
    let dateNaissance = lireDate(lire('naissance'));
    if (dateNaissance === undefined) {
      erreurs.push('Date de naissance illisible');
      dateNaissance = null;
    }
    if (!dateNaissance && age !== null) {
      // Seul l'âge est connu : le 1er janvier, pour que l'âge calculé tombe juste.
      dateNaissance = new Date(
        Date.UTC(new Date().getUTCFullYear() - age, 0, 1),
      );
    }

    const sexeTexte = normaliser(texte(lire('sexe')));
    let sexe = 'NON_PRECISE';
    if (['f', 'femme', 'feminin'].includes(sexeTexte)) sexe = 'FEMME';
    else if (['h', 'm', 'homme', 'masculin'].includes(sexeTexte))
      sexe = 'HOMME';
    else if (sexeTexte === 'autre') sexe = 'AUTRE';
    else if (sexeTexte)
      avertissements.push(`Sexe non reconnu (${texte(lire('sexe'))})`);

    const statutTexte = normaliser(texte(lire('statut')));
    const statut = STATUTS[statutTexte] ?? 'NON_PRECISE';
    if (statutTexte && !STATUTS[statutTexte]) {
      avertissements.push(`Statut non reconnu (${texte(lire('statut'))})`);
    }

    const handicapBrut = texte(lire('handicap'));
    const handicapTexte = normaliser(handicapBrut);
    const handicap =
      !!handicapTexte &&
      !['non', 'n', 'aucun', 'aucune', '0'].includes(handicapTexte);
    const typeHandicap =
      handicap && !['oui', 'o', '1'].includes(handicapTexte)
        ? handicapBrut
        : null;

    const { region, departement } = this.lireLieu(
      texte(lire('region')),
      texte(lire('departement')),
      avertissements,
    );

    return {
      ligne: numero,
      prenom,
      nom,
      email,
      telephone,
      integration: integration ?? null,
      age,
      dateNaissance,
      sexe,
      statut,
      handicap,
      typeHandicap,
      region,
      departement,
      etat: erreurs.length ? 'erreur' : 'nouveau',
      erreurs,
      avertissements,
    };
  }

  private lireLieu(
    regionBrute: string,
    departementBrut: string,
    avertissements: string[],
  ) {
    const trouver = (valeurs: string[], cherche: string) =>
      valeurs.find((v) => normaliser(v) === normaliser(cherche));

    let region = regionBrute
      ? trouver(Object.keys(REGIONS), regionBrute)
      : undefined;
    if (regionBrute && !region) {
      avertissements.push(`Région non reconnue (${regionBrute})`);
    }
    let departement: string | undefined;
    if (departementBrut) {
      departement = trouver(
        region ? REGIONS[region] : Object.values(REGIONS).flat(),
        departementBrut,
      );
      if (departement && !region) {
        region = Object.keys(REGIONS).find((r) =>
          REGIONS[r].includes(departement as string),
        );
      }
      if (!departement) {
        avertissements.push(`Département non reconnu (${departementBrut})`);
      }
    }
    return {
      // Une valeur non reconnue est gardée telle quelle plutôt que perdue.
      region: region ?? (regionBrute || null),
      departement: departement ?? (departementBrut || null),
    };
  }

  /* --------------------------------------------------------- actions ---- */

  async analyser(fichier: Express.Multer.File | undefined) {
    const lignes = await this.lireFichier(fichier);
    return {
      resume: this.resume(lignes),
      quotaEmails: await this.quota.restantAujourdhui(),
      // Le tableau n'a besoin que des lignes à regarder, et d'un échantillon.
      problemes: lignes
        .filter((l) => l.etat === 'erreur' || l.avertissements.length)
        .slice(0, 200),
      apercu: lignes.filter((l) => l.etat === 'nouveau').slice(0, 20),
    };
  }

  private resume(lignes: LigneImport[]) {
    return {
      total: lignes.length,
      nouveaux: lignes.filter((l) => l.etat === 'nouveau').length,
      dejaInscrits: lignes.filter((l) => l.etat === 'deja_inscrit').length,
      erreurs: lignes.filter((l) => l.etat === 'erreur').length,
      avertissements: lignes.filter((l) => l.avertissements.length).length,
    };
  }

  async confirmer(
    fichier: Express.Multer.File | undefined,
    adminId: number,
    envoyerInvitations: boolean,
  ) {
    // Le fichier est relu ici : rien de ce que le navigateur a affiché ne fait foi.
    const lignes = await this.lireFichier(fichier);
    const nouveaux = lignes.filter((l) => l.etat === 'nouveau');
    const maintenant = new Date();

    const { count } = await this.prisma.user.createMany({
      data: nouveaux.map((l) => ({
        email: l.email,
        username: l.email.split('@')[0],
        firstName: l.prenom || null,
        lastName: l.nom || null,
        telephone: l.telephone,
        sexe: l.sexe as never,
        statutProfessionnel: l.statut as never,
        handicap: l.handicap,
        typeHandicap: l.typeHandicap,
        dateNaissance: l.dateNaissance,
        pays: 'Sénégal',
        region: l.region,
        departement: l.departement,
        importeLe: maintenant,
        ...(l.integration ? { createdAt: l.integration } : {}),
      })),
      skipDuplicates: true,
    });

    this.journal.log(
      `Import par l'administrateur ${adminId} : ${count} compte(s) créé(s) sur ${lignes.length} ligne(s)`,
    );

    if (envoyerInvitations && count) void this.envoyerInvitations();

    return { ...this.resume(lignes), crees: count, envoyerInvitations };
  }

  /** Comptes importés dont la personne n'a pas encore repris la main. */
  private enAttente() {
    return {
      importeLe: { not: null },
      password: null,
      googleId: null,
      isActive: true,
    };
  }

  async bilan() {
    const [importes, enAttente, sansInvitation, quotaEmails] =
      await Promise.all([
        this.prisma.user.count({ where: { importeLe: { not: null } } }),
        this.prisma.user.count({ where: this.enAttente() }),
        this.prisma.user.count({
          where: { ...this.enAttente(), invitationEnvoyeeLe: null },
        }),
        this.quota.restantAujourdhui(),
      ]);
    return {
      importes,
      enAttente,
      actives: importes - enAttente,
      sansInvitation,
      envoiEnCours: this.envoiEnCours,
      quotaEmails,
    };
  }

  async relancer() {
    const aInviter = await this.prisma.user.count({
      where: this.aInviter(),
    });
    void this.envoyerInvitations();
    return { aInviter, quotaEmails: await this.quota.restantAujourdhui() };
  }

  /** Jamais invités, ou invités il y a plus de 3 jours sans réponse. */
  private aInviter() {
    return {
      ...this.enAttente(),
      OR: [
        { invitationEnvoyeeLe: null },
        {
          invitationEnvoyeeLe: {
            lt: new Date(Date.now() - 3 * 86_400_000),
          },
        },
      ],
    };
  }

  private envoiEnCours = false;

  /**
   * Envoie les invitations en attente, étalées dans le temps, jusqu'au quota du
   * jour. Ce qui reste sera repris par une relance : rien n'est perdu.
   */
  private async envoyerInvitations() {
    if (this.envoiEnCours) return;
    this.envoiEnCours = true;
    let envoyees = 0;
    try {
      const personnes = await this.prisma.user.findMany({
        where: this.aInviter(),
        select: { id: true, email: true, firstName: true },
        orderBy: { id: 'asc' },
      });
      const site = (this.config.get<string>('frontend.url') ?? '').replace(
        /\/+$/,
        '',
      );

      for (const personne of personnes) {
        if ((await this.quota.restantAujourdhui()) <= 0) break;
        const token = randomBytes(32).toString('hex');
        try {
          await this.prisma.passwordReset.deleteMany({
            where: { userId: personne.id },
          });
          await this.prisma.passwordReset.create({
            data: {
              userId: personne.id,
              token,
              expiresAt: new Date(Date.now() + VALIDITE_INVITATION),
            },
          });
          await this.mail.sendInvitation({
            to: personne.email,
            prenom: personne.firstName,
            lien: `${site}/reset-password?token=${token}&invitation=1`,
          });
          await this.prisma.user.update({
            where: { id: personne.id },
            data: { invitationEnvoyeeLe: new Date() },
          });
          envoyees += 1;
        } catch (erreur) {
          this.journal.warn(
            `Invitation non envoyée au compte ${personne.id} : ${erreur instanceof Error ? erreur.message : 'erreur'}`,
          );
        }
        await this.quota.pause();
      }
    } finally {
      this.envoiEnCours = false;
      this.journal.log(`${envoyees} invitation(s) envoyée(s)`);
    }
  }
}
