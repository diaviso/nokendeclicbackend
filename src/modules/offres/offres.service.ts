import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ForbiddenException,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  assainirHtml,
  extraireAccroche,
  fabriquerSlug,
  htmlVersTexte,
} from './contenu.util';
import {
  CHAMPS_LEGACY,
  CreateOffreDto,
  UpdateOffreDto,
  OffresFilterDto,
} from './dto';
import { NotificationsService } from '../notifications/notifications.service';
import { TypesOffresService } from '../types-offres/types-offres.service';
import { MediasService, type Demandeur } from '../medias/medias.service';

@Injectable()
export class OffresService {
  constructor(
    private prisma: PrismaService,
    private typesOffres: TypesOffresService,
    private medias: MediasService,
    @Inject(forwardRef(() => NotificationsService))
    private notificationsService: NotificationsService,
  ) {}

  /** Projection du type jointe à chaque offre : le front en a besoin pour
   *  l'affichage (libellé, icône, couleur) et pour rendre les champs. */
  private readonly typeSelect = {
    select: {
      id: true,
      code: true,
      libelle: true,
      icone: true,
      couleur: true,
      champs: {
        orderBy: { ordre: 'asc' as const },
        select: {
          id: true,
          code: true,
          libelle: true,
          type: true,
          obligatoire: true,
          options: true,
          aide: true,
          ordre: true,
        },
      },
    },
  };

  private readonly auteurSelect = {
    select: { id: true, username: true, pictureUrl: true },
  };

  /** Structure au nom de laquelle l'offre est publiée : nom et logo. */
  private readonly partenaireSelect = {
    select: { id: true, nom: true, logoUrl: true },
  };

  /** Centres où la formation est dispensée. */
  private readonly centresSelect = {
    select: { id: true, nom: true, logoUrl: true, ville: true },
    orderBy: { nom: 'asc' as const },
  };

  /**
   * Centres de formation à relier à l'offre, sous forme d'opération Prisma.
   * Seule l'administration les choisit, et seulement pour une formation. Une
   * offre qui cesse d'être une formation perd ses centres : le lien n'aurait
   * plus de sens. `undefined` : rien ne change.
   */
  private async centresDeLOffre(
    dto: CreateOffreDto | UpdateOffreDto,
    userRole: string | undefined,
    typeOffreId: number,
    creation: boolean,
    auteurId?: number,
  ) {
    const type = await this.prisma.typeOffre.findUnique({
      where: { id: typeOffreId },
      select: { code: true },
    });
    const estFormation = type?.code === 'FORMATION';
    const demandes =
      userRole === 'ADMIN' && Array.isArray(dto.centreFormationIds)
        ? [...new Set(dto.centreFormationIds)]
        : undefined;

    if (!estFormation) {
      if (demandes?.length) {
        throw new BadRequestException(
          'Seule une offre de formation peut être rattachée à un centre',
        );
      }
      return creation ? undefined : { set: [] };
    }
    // Une formation déposée par un centre lui est rattachée d'office : c'est ce
    // lien qui la fait paraître sur sa fiche.
    if (creation && userRole === 'PARTENAIRE' && auteurId) {
      const compte = await this.prisma.user.findUnique({
        where: { id: auteurId },
        select: { centreGereId: true },
      });
      return compte?.centreGereId
        ? { connect: [{ id: compte.centreGereId }] }
        : undefined;
    }
    if (demandes === undefined) return undefined;
    if (demandes.length) {
      const n = await this.prisma.centreFormation.count({
        where: { id: { in: demandes } },
      });
      if (n !== demandes.length) {
        throw new BadRequestException('Centre de formation inconnu');
      }
    }
    const liens = demandes.map((id) => ({ id }));
    return creation ? { connect: liens } : { set: liens };
  }

  /**
   * Structure à rattacher à l'offre. Un partenaire publie toujours au nom de
   * sa propre structure ; seule l'administration choisit, et peut retirer le
   * rattachement avec `null`. `undefined` : rien ne change.
   */
  private async partenaireDeLOffre(
    dto: CreateOffreDto | UpdateOffreDto,
    userId: number,
    userRole?: string,
  ): Promise<number | null | undefined> {
    if (userRole === 'PARTENAIRE') {
      const fiche = await this.prisma.entreprisePartenaire.findUnique({
        where: { userId },
        select: { id: true },
      });
      return fiche?.id;
    }
    if (userRole !== 'ADMIN' || dto.partenaireId === undefined) return undefined;
    if (dto.partenaireId === null) return null;
    const fiche = await this.prisma.entreprisePartenaire.findUnique({
      where: { id: dto.partenaireId },
      select: { id: true },
    });
    if (!fiche) throw new BadRequestException('Structure partenaire inconnue');
    return fiche.id;
  }

  /**
   * Met la réponse à la forme attendue par les deux frontends.
   *
   * `typeOffre` reste une **chaîne** (le code) : c'est ce que lisent l'ancien
   * front Vite — qui l'utilise comme clé de ses tables de libellés — et le
   * nouveau. Renvoyer l'objet sous ce nom ferait disparaître silencieusement
   * toutes les pastilles de type sur une application en production.
   *
   * L'objet complet (libellé, icône, couleur, définition des champs) est
   * exposé sous `type`, que seul le nouveau front consomme.
   *
   * Les anciennes colonnes spécifiques sont par ailleurs remontées à plat
   * depuis `champs`, pour que l'ancien front continue d'afficher salaire,
   * organisme ou pays de bourse. À retirer une fois l'ancien front déposé.
   */
  private serialiser<T extends Record<string, any>>(offre: T) {
    if (!offre) return offre;

    const { typeOffre, champs, ...reste } = offre;
    const valeurs = (champs ?? {}) as Record<string, unknown>;

    return {
      ...reste,
      ...valeurs,
      champs: valeurs,
      typeOffre: typeOffre?.code ?? null,
      type: typeOffre ?? null,
    };
  }

  /**
   * Résout le type et les valeurs de champs à partir d'une requête, qu'elle
   * vienne du nouveau front (`typeOffreId` + `champs`) ou de l'ancien
   * (`typeOffre` en code + champs spécifiques à plat).
   */
  private async resoudreEntree(
    dto: CreateOffreDto | UpdateOffreDto,
    typeParDefaut?: number,
  ) {
    let typeOffreId = dto.typeOffreId ?? typeParDefaut;

    if (!typeOffreId && dto.typeOffre) {
      const type = await this.prisma.typeOffre.findUnique({
        where: { code: dto.typeOffre.toUpperCase() },
        select: { id: true },
      });
      if (!type) {
        throw new NotFoundException(
          `Type d'offre « ${dto.typeOffre} » introuvable`,
        );
      }
      typeOffreId = type.id;
    }

    if (!typeOffreId) {
      throw new BadRequestException("Le type d'offre est requis");
    }

    // Champs hérités envoyés à plat : repliés dans `champs`, sans écraser une
    // valeur explicitement fournie sous la nouvelle forme.
    const heritees: Record<string, unknown> = {};
    const brut = dto as unknown as Record<string, unknown>;
    for (const code of CHAMPS_LEGACY) {
      const valeur = brut[code];
      if (valeur !== undefined && valeur !== null && valeur !== '') {
        heritees[code] = valeur;
      }
    }

    const champs = await this.typesOffres.validerValeurs(typeOffreId, {
      ...heritees,
      ...(dto.champs ?? {}),
    });

    return { typeOffreId, champs };
  }

  /** Retire du DTO les clés qui ne sont pas des colonnes de la table. */
  private sansClesNonColonnes(dto: CreateOffreDto | UpdateOffreDto) {
    const reste = { ...(dto as unknown as Record<string, unknown>) };

    // Ces clés sont reprises plus loin, après transformation : les laisser
    // passer telles quelles écraserait le résultat du traitement.
    for (const cle of [
      'champs',
      'typeOffre',
      'typeOffreId',
      'dateLimite',
      'contenuHtml',
      'extrait',
      'description',
      'estBrouillon',
      'datePublicationPrevue',
      // La couverture se choisit dans la médiathèque, jamais par une URL libre.
      'imageUrl',
      'imageId',
      // Décidé par le serveur selon le rôle (voir `partenaireDeLOffre`).
      'partenaireId',
      // Relation, traitée par `centresDeLOffre`.
      'centreFormationIds',
    ]) {
      delete reste[cle];
    }
    for (const code of CHAMPS_LEGACY) {
      delete reste[code];
    }

    return reste as Omit<
      CreateOffreDto,
      'champs' | 'typeOffre' | 'typeOffreId' | 'dateLimite'
    >;
  }

  /**
   * Met le contenu rédactionnel en forme avant enregistrement.
   *
   * Trois représentations du même texte, dérivées les unes des autres quand
   * l'auteur ne les fournit pas : le balisage pour la page, le texte brut pour
   * la recherche et l'assistant, l'accroche pour les listes et les aperçus de
   * partage. Les laisser à la charge du client, c'est accepter qu'elles
   * divergent.
   */
  private async preparerContenu(
    dto: CreateOffreDto | UpdateOffreDto,
    offreId?: number,
  ) {
    const html = assainirHtml(dto.contenuHtml);
    const texte = html ? htmlVersTexte(html) : (dto.description ?? '');

    const donnees: Record<string, unknown> = {};
    if (dto.contenuHtml !== undefined) donnees.contenuHtml = html;

    // La description reste la source de vérité en texte : elle est reprise du
    // balisage quand l'éditeur est utilisé, pour que les deux ne divergent pas.
    if (html) donnees.description = texte;
    else if (dto.description !== undefined)
      donnees.description = dto.description;

    if (dto.extrait !== undefined) {
      donnees.extrait =
        dto.extrait?.trim() || (texte ? extraireAccroche(texte) : null);
    } else if (html) {
      donnees.extrait = extraireAccroche(texte);
    }

    if (dto.titre) {
      donnees.slug = await this.slugUnique(fabriquerSlug(dto.titre), offreId);
    }

    return donnees;
  }

  /**
   * Rend la portion d'adresse unique.
   *
   * Deux offres peuvent légitimement porter le même titre — « Stage
   * communication » revient chaque année. Un suffixe numérique les départage
   * plutôt qu'un rejet de la publication.
   */
  private async slugUnique(base: string, offreId?: number): Promise<string> {
    const racine = base || 'offre';

    for (let suffixe = 0; suffixe < 50; suffixe += 1) {
      const candidat = suffixe === 0 ? racine : `${racine}-${suffixe + 1}`;
      const occupe = await this.prisma.offre.findFirst({
        where: { slug: candidat, ...(offreId ? { id: { not: offreId } } : {}) },
        select: { id: true },
      });
      if (!occupe) return candidat;
    }

    return `${racine}-${Date.now()}`;
  }

  async create(dto: CreateOffreDto, auteurId: number, auteurRole?: string) {
    // Les valeurs sont validées contre la définition du type : obligatoires
    // présents, types respectés, clés inconnues écartées.
    const { typeOffreId, champs } = await this.resoudreEntree(dto);
    const reste = this.sansClesNonColonnes(dto);
    const dateLimite = dto.dateLimite;

    // Une offre déposée par un partenaire attend une relecture ; celles de
    // l'administration entrent directement au catalogue. Le rôle est lu ici
    // plutôt que transmis par le client : c'est le serveur qui décide.
    const enAttente = auteurRole === 'PARTENAIRE';

    const contenu = await this.preparerContenu(dto);
    const brouillon = dto.estBrouillon === true;

    // Choisie avant l'enregistrement : l'image est en médiathèque, il n'y a
    // plus à attendre que l'offre existe pour lui donner sa couverture.
    const couverture = dto.imageId
      ? await this.medias.pourOffre(dto.imageId, {
          id: auteurId,
          role: auteurRole,
        })
      : null;

    const partenaireId = await this.partenaireDeLOffre(dto, auteurId, auteurRole);
    const centresFormation = await this.centresDeLOffre(
      dto,
      auteurRole,
      typeOffreId,
      true,
      auteurId,
    );

    const offre = await this.prisma.offre.create({
      data: {
        ...reste,
        ...contenu,
        typeOffreId,
        ...(partenaireId !== undefined ? { partenaireId } : {}),
        ...(centresFormation ? { centresFormation } : {}),
        typeEmploi: dto.typeEmploi as any,
        secteur: dto.secteur as any,
        niveauExperience: dto.niveauExperience as any,
        dateLimite: dateLimite ? new Date(dateLimite) : null,
        datePublicationPrevue: dto.datePublicationPrevue
          ? new Date(dto.datePublicationPrevue)
          : null,
        champs,
        auteurId,
        ...(couverture
          ? {
              imageId: couverture.id,
              imageUrl: couverture.url,
              imageAlt: dto.imageAlt || couverture.alt || undefined,
            }
          : {}),
        estBrouillon: brouillon,
        // Un brouillon n'entre pas en modération : il n'est pas terminé, et
        // faire relire un texte inachevé fait perdre son temps à tout le monde.
        statutModeration: brouillon
          ? 'EN_ATTENTE'
          : enAttente
            ? 'EN_ATTENTE'
            : 'PUBLIEE',
      } as any,
      include: {
        auteur: this.auteurSelect,
        typeOffre: this.typeSelect,
        partenaire: this.partenaireSelect,
        centresFormation: this.centresSelect,
      },
    });

    // Pas de notification tant que l'offre n'est pas visible : annoncer aux
    // membres une offre qu'ils ne peuvent pas ouvrir ne ferait qu'un lien mort.
    // Elle part à la validation (voir `moderer`).
    if (!enAttente && !brouillon) {
      await this.notificationsService.notifyNewOffre(offre.id, offre.titre);
    }

    return this.serialiser(offre);
  }

  /**
   * Tranche la modération d'une offre.
   *
   * Une offre refusée n'est pas supprimée : son auteur doit pouvoir lire le
   * motif, corriger et soumettre à nouveau. La notification aux membres part au
   * moment de la validation, et non du dépôt — c'est là que l'offre devient
   * réellement consultable.
   */
  async moderer(
    id: number,
    decision: { statut: 'PUBLIEE' | 'REFUSEE'; motif?: string },
    moderateurId: number,
  ) {
    const offre = await this.prisma.offre.findUnique({
      where: { id },
      select: { id: true, titre: true, statutModeration: true },
    });

    if (!offre) {
      throw new NotFoundException('Offre non trouvée');
    }

    if (decision.statut === 'REFUSEE' && !decision.motif?.trim()) {
      throw new BadRequestException(
        'Un refus doit être motivé : le partenaire ne peut pas corriger sans savoir quoi.',
      );
    }

    const misAJour = await this.prisma.offre.update({
      where: { id },
      data: {
        statutModeration: decision.statut,
        motifRefus:
          decision.statut === 'REFUSEE' ? decision.motif?.trim() : null,
        dateModeration: new Date(),
        modereParId: moderateurId,
      },
      include: {
        auteur: this.auteurSelect,
        typeOffre: this.typeSelect,
        partenaire: this.partenaireSelect,
        centresFormation: this.centresSelect,
      },
    });

    // La notification ne part qu'à la première publication : revalider une
    // offre déjà passée au catalogue ne doit pas la réannoncer à tout le monde.
    if (decision.statut === 'PUBLIEE' && offre.statutModeration !== 'PUBLIEE') {
      await this.notificationsService.notifyNewOffre(
        misAJour.id,
        misAJour.titre,
      );
    }

    return this.serialiser(misAJour);
  }

  /** File d'attente de la console : les dépôts en attente, les plus anciens d'abord. */
  async findEnAttente() {
    const offres = await this.prisma.offre.findMany({
      where: { statutModeration: 'EN_ATTENTE' },
      // Les plus anciens d'abord : c'est celui qui attend depuis le plus
      // longtemps qui doit être traité en premier.
      orderBy: { createdAt: 'asc' },
      include: {
        auteur: this.auteurSelect,
        typeOffre: this.typeSelect,
        partenaire: this.partenaireSelect,
        centresFormation: this.centresSelect,
      },
    });

    return offres.map((offre) => this.serialiser(offre));
  }

  async findAll(filters: OffresFilterDto) {
    const { page = 1, limit = 20, ...filterParams } = filters;
    const skip = (page - 1) * limit;

    // Le catalogue ne montre que ce qui est validé. Le filtre est posé en
    // premier et n'est jamais surchargé par les paramètres de requête : c'est
    // la seule barrière entre un dépôt non relu et l'ensemble des membres.
    const where: any = {
      statutModeration: 'PUBLIEE',
      // Un brouillon n'est pas une offre : il n'appartient qu'à son auteur.
      estBrouillon: false,
      // Publication différée : tant que la date n'est pas atteinte, l'offre
      // reste hors catalogue. `null` couvre les offres sans programmation.
      OR: [
        { datePublicationPrevue: null },
        { datePublicationPrevue: { lte: new Date() } },
      ],
    };

    // Le filtre accepte le code (liens partagés) ou l'identifiant.
    if (filterParams.typeOffreId) {
      where.typeOffreId = filterParams.typeOffreId;
    } else if (filterParams.typeOffre) {
      where.typeOffre = { code: filterParams.typeOffre.toUpperCase() };
    }

    if (filterParams.typeEmploi) where.typeEmploi = filterParams.typeEmploi;
    if (filterParams.secteur) where.secteur = filterParams.secteur;
    if (filterParams.niveauExperience) {
      where.niveauExperience = filterParams.niveauExperience;
    }
    if (filterParams.localisation) {
      where.localisation = {
        contains: filterParams.localisation,
        mode: 'insensitive',
      };
    }
    if (filterParams.tag) where.tags = { has: filterParams.tag };
    if (filterParams.partenaireId) where.partenaireId = filterParams.partenaireId;
    if (filterParams.centreFormationId) {
      where.centresFormation = { some: { id: filterParams.centreFormationId } };
    }
    if (filterParams.typePartenaire) {
      where.partenaire = { typePartenaire: { slug: filterParams.typePartenaire } };
    }

    if (filterParams.echeance === 'depassee') {
      where.dateLimite = { lt: new Date() };
    } else if (filterParams.echeance === 'ouverte') {
      // Une offre sans date limite est ouverte : candidature spontanée,
      // programme permanent. L'exclure la ferait disparaître du filtre le plus
      // consulté.
      //
      // Passé par `AND` et non par `where.OR`, déjà pris par la recherche
      // par mot-clé : deux `OR` sur le même objet, le second écraserait le
      // premier et la recherche textuelle serait silencieusement perdue.
      where.AND = [
        ...(where.AND ?? []),
        { OR: [{ dateLimite: null }, { dateLimite: { gte: new Date() } }] },
      ];
    }
    if (filterParams.keyword) {
      where.OR = [
        { titre: { contains: filterParams.keyword, mode: 'insensitive' } },
        {
          description: { contains: filterParams.keyword, mode: 'insensitive' },
        },
        { entreprise: { contains: filterParams.keyword, mode: 'insensitive' } },
      ];
    }

    const [data, total] = await Promise.all([
      this.prisma.offre.findMany({
        where,
        skip,
        take: limit,
        orderBy: { datePublication: 'desc' },
        include: {
          auteur: this.auteurSelect,
          typeOffre: this.typeSelect,
          partenaire: this.partenaireSelect,
          centresFormation: this.centresSelect,
          _count: {
            select: { commentaires: true, retours: true, likes: true },
          },
        },
      }),
      this.prisma.offre.count({ where }),
    ]);

    return {
      data: data.map((offre) => this.serialiser(offre)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      hasMore: skip + data.length < total,
    };
  }

  async findById(id: number, estConnecte = false, consultantId?: number) {
    const offre = await this.prisma.offre.findUnique({
      where: { id },
      include: {
        // Pas d'email : cette route est publique (rendu serveur des pages
        // d'offres). L'adresse de l'auteur reste accessible aux administrateurs
        // via GET /api/admin/offres/:id.
        auteur: this.auteurSelect,
        typeOffre: this.typeSelect,
        partenaire: this.partenaireSelect,
        centresFormation: this.centresSelect,
        commentaires: {
          include: {
            auteur: { select: { id: true, username: true, pictureUrl: true } },
          },
          orderBy: { datePublication: 'desc' },
        },
        fichiers: { orderBy: { createdAt: 'desc' } },
        _count: { select: { commentaires: true, retours: true, likes: true } },
      },
    });

    // Une offre non validée n'existe pas pour le public : renvoyer 403 plutôt
    // que 404 confirmerait son existence, et l'adresse d'un dépôt en attente
    // suffirait alors à contourner la relecture en la partageant.
    if (!offre || offre.statutModeration !== 'PUBLIEE') {
      throw new NotFoundException('Offre non trouvée');
    }

    await this.prisma.offre.update({
      where: { id },
      data: { viewCount: { increment: 1 } },
    });

    if (consultantId) void this.consignerConsultation(id, consultantId);

    const complete = this.serialiser(offre);
    return estConnecte ? complete : this.enApercu(complete);
  }

  /**
   * Trace nominative de la consultation, au plus une par personne et par offre
   * sur 30 minutes. Sans attente ni propagation d'erreur : un échec de suivi ne
   * doit jamais empêcher d'afficher une offre.
   */
  private async consignerConsultation(offreId: number, userId: number) {
    try {
      const recente = await this.prisma.consultationOffre.findFirst({
        where: {
          offreId,
          userId,
          date: { gte: new Date(Date.now() - 30 * 60 * 1000) },
        },
        select: { id: true },
      });
      if (!recente) {
        await this.prisma.consultationOffre.create({
          data: { offreId, userId },
        });
      }
    } catch {
      // Le suivi est secondaire.
    }
  }

  /**
   * Version réduite servie aux visiteurs sans compte.
   *
   * La consultation d'une offre demande un compte. Renvoyer une redirection
   * plutôt qu'un aperçu aurait coûté deux choses auxquelles on tient : les
   * moteurs n'indexeraient plus rien, et un lien partagé sur WhatsApp
   * n'afficherait plus ni titre ni image — or c'est ainsi que la plupart des
   * offres circulent.
   *
   * Le tri est fait ici, côté serveur, et non masqué à l'affichage : ce qui
   * n'est pas envoyé ne peut pas être lu dans le code source de la page.
   */
  private enApercu(offre: Record<string, any>) {
    const {
      description,
      contenuHtml,
      url,
      documentUrl,
      documentName,
      documentType,
      fichiers,
      champs,
      champsAffichables,
      commentaires,
      emailCandidature,
      instructionsCandidature,
      salaireMin,
      salaireMax,
      auteur,
      ...visible
    } = offre;

    return {
      ...visible,
      // L'accroche est faite pour être lue de tous : c'est elle qui doit
      // donner envie de créer un compte.
      extrait:
        offre.extrait ??
        (typeof description === 'string'
          ? `${description.replace(/\s+/g, ' ').slice(0, 220).trim()}…`
          : null),
      // Le nom de l'auteur reste, son profil non : il situe l'annonce sans
      // livrer de fiche.
      auteur: auteur ? { username: auteur.username } : null,
      /** Marque lue par la page pour proposer la connexion. */
      apercuSeulement: true,
    };
  }

  /**
   * Offre telle que son auteur ou l'administration doit la voir, quel que soit
   * son état de modération — c'est ce que charge le formulaire de modification.
   *
   * Distincte de `findById`, qui sert le catalogue public : celle-ci exige une
   * session, ne compte pas de vue, et laisse passer les dépôts en attente.
   */
  async findPourEdition(id: number, userId: number, userRole: string) {
    const offre = await this.prisma.offre.findUnique({
      where: { id },
      include: {
        auteur: this.auteurSelect,
        typeOffre: this.typeSelect,
        centresFormation: this.centresSelect,
        fichiers: { orderBy: { createdAt: 'desc' as const } },
      },
    });

    if (!offre) {
      throw new NotFoundException('Offre non trouvée');
    }

    if (offre.auteurId !== userId && userRole !== 'ADMIN') {
      throw new ForbiddenException('Vous ne pouvez pas consulter cette offre');
    }

    return this.serialiser(offre);
  }

  async update(
    id: number,
    dto: UpdateOffreDto,
    userId: number,
    userRole: string,
  ) {
    const offre = await this.prisma.offre.findUnique({ where: { id } });

    if (!offre) {
      throw new NotFoundException('Offre non trouvée');
    }

    if (offre.auteurId !== userId && userRole !== 'ADMIN') {
      throw new ForbiddenException('Vous ne pouvez pas modifier cette offre');
    }

    // Le type peut changer : les valeurs sont revalidées contre la définition
    // du type cible, ce qui écarte au passage les champs de l'ancien type.
    const { typeOffreId, champs } = await this.resoudreEntree(
      {
        ...dto,
        // Sans valeurs fournies, on repart de celles déjà enregistrées : une
        // mise à jour partielle ne doit pas vider les champs du type.
        champs: dto.champs ?? (offre.champs as Record<string, unknown>),
      },
      offre.typeOffreId,
    );

    const reste = this.sansClesNonColonnes(dto);
    const dateLimite = dto.dateLimite;

    // Une modification par un partenaire renvoie l'offre en relecture. Sans
    // cela, la modération se contourne en une manœuvre : déposer une annonce
    // inoffensive, attendre sa validation, puis la réécrire entièrement. Une
    // modification par l'administration ne change évidemment rien.
    const repasseEnRelecture = userRole !== 'ADMIN';

    const contenu = await this.preparerContenu(dto, id);

    // `imageId` absent : la couverture ne change pas. `null` : elle est
    // retirée. Un identifiant : l'image de la médiathèque la remplace.
    let couverture: Record<string, unknown> = {};
    if (dto.imageId === null) {
      couverture = { imageId: null, imageUrl: null };
    } else if (dto.imageId !== undefined) {
      const image = await this.medias.pourOffre(dto.imageId, {
        id: userId,
        role: userRole,
      });
      couverture = {
        imageId: image.id,
        imageUrl: image.url,
        ...(!dto.imageAlt && !offre.imageAlt && image.alt
          ? { imageAlt: image.alt }
          : {}),
      };
    }
    // Une offre qui quitte l'état de brouillon entre en relecture comme une
    // publication neuve : c'est à ce moment-là qu'elle devient une annonce.
    const sortDeBrouillon = offre.estBrouillon && dto.estBrouillon === false;

    const partenaireId = await this.partenaireDeLOffre(dto, userId, userRole);
    const centresFormation = await this.centresDeLOffre(
      dto,
      userRole,
      typeOffreId,
      false,
    );

    const misAJour = await this.prisma.offre.update({
      where: { id },
      data: {
        ...reste,
        ...contenu,
        typeOffreId,
        typeEmploi: dto.typeEmploi as any,
        secteur: dto.secteur as any,
        niveauExperience: dto.niveauExperience as any,
        dateLimite: dateLimite ? new Date(dateLimite) : null,
        ...(dto.datePublicationPrevue !== undefined
          ? {
              datePublicationPrevue: dto.datePublicationPrevue
                ? new Date(dto.datePublicationPrevue)
                : null,
            }
          : {}),
        ...(dto.estBrouillon !== undefined
          ? { estBrouillon: dto.estBrouillon }
          : {}),
        champs,
        ...couverture,
        ...(partenaireId !== undefined ? { partenaireId } : {}),
        ...(centresFormation ? { centresFormation } : {}),
        ...(repasseEnRelecture || sortDeBrouillon
          ? {
              statutModeration: 'EN_ATTENTE' as const,
              motifRefus: null,
              dateModeration: null,
              modereParId: null,
            }
          : {}),
      },
      include: {
        auteur: this.auteurSelect,
        typeOffre: this.typeSelect,
        partenaire: this.partenaireSelect,
        centresFormation: this.centresSelect,
      },
    });

    return this.serialiser(misAJour);
  }

  /**
   * Met à jour la photo de couverture ou le document principal.
   *
   * `userId` est optionnel : les appels internes (création avec document, où
   * l'appartenance vient d'être établie) le laissent de côté, les endpoints
   * exposés le fournissent pour que l'autorisation soit vérifiée ici plutôt
   * que dupliquée dans le contrôleur.
   */
  async updateMedia(
    id: number,
    data: {
      imageUrl?: string | null;
      documentUrl?: string | null;
      documentName?: string | null;
      documentType?: string | null;
    },
    auteur?: { userId: number; userRole: string },
  ) {
    if (auteur) {
      const offre = await this.prisma.offre.findUnique({
        where: { id },
        select: { auteurId: true },
      });
      if (!offre) throw new NotFoundException('Offre non trouvée');
      if (offre.auteurId !== auteur.userId && auteur.userRole !== 'ADMIN') {
        throw new ForbiddenException('Vous ne pouvez pas modifier cette offre');
      }
    }

    return this.prisma.offre.update({ where: { id }, data });
  }

  /**
   * Change la couverture d'une offre existante : une image de la médiathèque,
   * ou aucune. Le texte alternatif de l'image est repris s'il manque à l'offre.
   *
   * Retirer une couverture ne supprime pas le fichier : d'autres offres
   * peuvent l'afficher, et il reste disponible en médiathèque.
   */
  async definirCouverture(
    id: number,
    mediaId: number | null,
    demandeur: Demandeur,
  ) {
    const offre = await this.assurerDroit(id, demandeur);
    if (mediaId === null) {
      return this.prisma.offre.update({
        where: { id },
        data: { imageId: null, imageUrl: null },
      });
    }
    const image = await this.medias.pourOffre(mediaId, demandeur);
    return this.prisma.offre.update({
      where: { id },
      data: {
        imageId: image.id,
        imageUrl: image.url,
        ...(!offre.imageAlt && image.alt ? { imageAlt: image.alt } : {}),
      },
    });
  }

  /** L'offre existe, et le demandeur en est l'auteur ou administre. */
  async assurerDroit(id: number, demandeur: Demandeur) {
    const offre = await this.prisma.offre.findUnique({
      where: { id },
      select: { auteurId: true, imageAlt: true },
    });
    if (!offre) throw new NotFoundException('Offre non trouvée');
    if (offre.auteurId !== demandeur.id && demandeur.role !== 'ADMIN') {
      throw new ForbiddenException('Vous ne pouvez pas modifier cette offre');
    }
    return offre;
  }

  async delete(id: number, userId: number, userRole: string) {
    const offre = await this.prisma.offre.findUnique({ where: { id } });

    if (!offre) {
      throw new NotFoundException('Offre non trouvée');
    }

    if (offre.auteurId !== userId && userRole !== 'ADMIN') {
      throw new ForbiddenException('Vous ne pouvez pas supprimer cette offre');
    }

    await this.prisma.offre.delete({ where: { id } });
    return { message: 'Offre supprimée avec succès' };
  }

  /**
   * Référentiel des valeurs proposées dans les formulaires.
   * Les types viennent désormais de la base ; les autres restent des
   * énumérations du schéma.
   */
  async getTypes() {
    const typeOffre = await this.prisma.typeOffre.findMany({
      where: { estActif: true },
      orderBy: [{ ordre: 'asc' }, { libelle: 'asc' }],
      select: {
        id: true,
        code: true,
        libelle: true,
        icone: true,
        couleur: true,
      },
    });

    return {
      typeOffre,
      typeEmploi: [
        'CDI',
        'CDD',
        'STAGE',
        'ALTERNANCE',
        'FREELANCE',
        'INTERIM',
        'SAISONNIER',
        'TEMPS_PARTIEL',
        'TEMPS_PLEIN',
      ],
      secteur: [
        'INFORMATIQUE',
        'FINANCE',
        'SANTE',
        'EDUCATION',
        'COMMERCE',
        'INDUSTRIE',
        'AGRICULTURE',
        'TOURISME',
        'TRANSPORT',
        'COMMUNICATION',
        'ADMINISTRATION',
        'ARTISANAT',
        'CONSTRUCTION',
        'ENERGIE',
        'ENVIRONNEMENT',
        'JURIDIQUE',
        'MARKETING',
        'RESSOURCES_HUMAINES',
        'RECHERCHE',
        'AUTRE',
      ],
      niveauExperience: ['DEBUTANT', 'JUNIOR', 'CONFIRME', 'SENIOR', 'EXPERT'],
    };
  }

  /**
   * Les comptages n'incluent que les offres validées : ils alimentent la page
   * d'accueil et les compteurs par catégorie, qui doivent correspondre à ce
   * qu'un visiteur trouvera réellement en cliquant.
   */
  async count() {
    return this.prisma.offre.count({ where: { statutModeration: 'PUBLIEE' } });
  }

  /** Comptage par type — dérivé de la table, plus d'une liste figée. */
  async countByType() {
    const groupes = await this.prisma.offre.groupBy({
      by: ['typeOffreId'],
      where: { statutModeration: 'PUBLIEE' },
      _count: { typeOffreId: true },
    });

    const types = await this.prisma.typeOffre.findMany({
      select: { id: true, code: true, libelle: true },
    });

    return types.map((type) => ({
      id: type.id,
      code: type.code,
      libelle: type.libelle,
      count:
        groupes.find((g) => g.typeOffreId === type.id)?._count.typeOffreId ?? 0,
    }));
  }

  async countBySecteur() {
    return this.prisma.offre.groupBy({
      by: ['secteur'],
      where: { statutModeration: 'PUBLIEE' },
      _count: { secteur: true },
    });
  }

  async getTopOffres(limit = 5) {
    return this.prisma.offre.findMany({
      where: { statutModeration: 'PUBLIEE' },
      take: limit,
      orderBy: { retours: { _count: 'desc' } },
      include: {
        auteur: { select: { id: true, username: true } },
        typeOffre: { select: { code: true, libelle: true } },
        _count: { select: { retours: true } },
      },
    });
  }

  async findByAuteur(auteurId: number) {
    const offres = await this.prisma.offre.findMany({
      where: { auteurId },
      orderBy: { datePublication: 'desc' },
      include: {
        typeOffre: this.typeSelect,
        _count: { select: { commentaires: true, retours: true, likes: true } },
      },
    });

    return offres.map((offre) => this.serialiser(offre));
  }
}
