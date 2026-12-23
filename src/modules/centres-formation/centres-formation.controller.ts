import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CataloguesService } from './catalogues.service';
import { CentresFormationService } from './centres-formation.service';
import { CentresStatistiquesService } from './centres-statistiques.service';
import { TAILLE_MAX_CATALOGUE } from './fichier-catalogue.util';
import { StorageService } from '../storage/storage.service';
import {
  CatalogueDto,
  CataloguesFiltreDto,
  CentreFormationDto,
  CentresFiltreDto,
  ConsultationCentreDto,
  DecisionCatalogueDto,
  FormationsDuCentreDto,
  GestionnairesDuCentreDto,
  PeriodeDto,
} from './dto/centre-formation.dto';
import { CurrentUser, Public, Roles } from '../../common';
import { RolesGuard } from '../../common/guards';

/** Le poids est plafonné dès la réception, avant toute lecture du fichier. */
const FichierCatalogue = () =>
  FileInterceptor('file', { limits: { fileSize: TAILLE_MAX_CATALOGUE } });

/**
 * Centres de formation : annuaire public, espace du centre et gestion par
 * l'administration. Les routes nommées sont déclarées avant `:id`, qui sinon
 * les capturerait.
 */
@ApiTags('Centres de formation')
@ApiBearerAuth()
@Controller('api/centres-formation')
export class CentresFormationController {
  constructor(
    private centres: CentresFormationService,
    private catalogues: CataloguesService,
    private statistiques: CentresStatistiquesService,
    private storage: StorageService,
  ) {}

  /* ----------------------------------------------------- Espace du centre */

  /*
   * Aucune de ces routes ne prend l'identifiant du centre : il est lu sur le
   * compte connecté. Un centre ne peut donc pas demander les chiffres d'un
   * autre, même en appelant l'API directement.
   */

  @UseGuards(RolesGuard)
  @Roles('PARTENAIRE' as any)
  @Get('mon-centre')
  @ApiOperation({ summary: 'Centre géré par mon compte' })
  async monCentre(@CurrentUser('id') userId: number) {
    return { centre: await this.centres.centreGere(userId) };
  }

  @UseGuards(RolesGuard)
  @Roles('PARTENAIRE' as any)
  @Get('mon-centre/statistiques')
  @ApiOperation({ summary: 'Visibilité de mon centre' })
  async mesStatistiques(@CurrentUser('id') userId: number) {
    return this.statistiques.duCentre(await this.centreDuCompte(userId));
  }

  @UseGuards(RolesGuard)
  @Roles('PARTENAIRE' as any)
  @Post('mon-centre/catalogues')
  @UseInterceptors(FichierCatalogue())
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Déposer un catalogue, soumis à validation' })
  async deposerCatalogue(
    @CurrentUser('id') userId: number,
    @Body() dto: CatalogueDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    const centreId = await this.centreDuCompte(userId);
    return this.catalogues.deposer(centreId, userId, dto, file, false);
  }

  @UseGuards(RolesGuard)
  @Roles('PARTENAIRE' as any)
  @Put('mon-centre/catalogues/:id')
  @UseInterceptors(FichierCatalogue())
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Corriger un catalogue : il repasse en validation' })
  async corrigerCatalogue(
    @CurrentUser('id') userId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CatalogueDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    const centreId = await this.centreDuCompte(userId);
    return this.catalogues.corriger(id, centreId, dto, file);
  }

  @UseGuards(RolesGuard)
  @Roles('PARTENAIRE' as any)
  @Delete('mon-centre/catalogues/:id')
  @ApiOperation({ summary: 'Retirer un de mes catalogues' })
  async retirerCatalogue(
    @CurrentUser('id') userId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.catalogues.supprimer(id, await this.centreDuCompte(userId));
  }

  private async centreDuCompte(userId: number) {
    const id = await this.centres.idDuCentreGere(userId);
    if (!id) {
      throw new ForbiddenException(
        "Votre compte n'est relié à aucun centre de formation",
      );
    }
    return id;
  }

  /* -------------------------------------------------------- Administration */

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Get('administration/statistiques')
  @ApiOperation({ summary: 'Visibilité comparée de tous les centres' })
  async statistiquesDesCentres(@Query() periode: PeriodeDto) {
    return this.statistiques.tous(periode.jours ?? 0);
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Get('administration/catalogues')
  @ApiOperation({ summary: 'Catalogues déposés, tous centres confondus' })
  async listerCatalogues(@Query() filtre: CataloguesFiltreDto) {
    return this.catalogues.lister(filtre.statut);
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Patch('administration/catalogues/:id/moderation')
  @ApiOperation({ summary: 'Publier ou refuser un catalogue' })
  async modererCatalogue(
    @CurrentUser('id') adminId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: DecisionCatalogueDto,
  ) {
    return this.catalogues.moderer(id, dto, adminId);
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Delete('administration/catalogues/:id')
  @ApiOperation({ summary: 'Supprimer un catalogue' })
  async supprimerCatalogue(@Param('id', ParseIntPipe) id: number) {
    return this.catalogues.supprimer(id);
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Get('administration/:id/statistiques')
  @ApiOperation({ summary: "Visibilité d'un centre" })
  async statistiquesDuCentre(@Param('id', ParseIntPipe) id: number) {
    return this.statistiques.duCentre(id);
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Get('administration/:id/catalogues')
  @ApiOperation({ summary: "Catalogues d'un centre" })
  async cataloguesDuCentre(@Param('id', ParseIntPipe) id: number) {
    return this.catalogues.duCentre(id);
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Post('administration/:id/catalogues')
  @UseInterceptors(FichierCatalogue())
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: "Publier un catalogue au nom d'un centre" })
  async publierCatalogue(
    @CurrentUser('id') adminId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CatalogueDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.catalogues.deposer(id, adminId, dto, file, true);
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Put('administration/:id/gestionnaires')
  @ApiOperation({ summary: 'Comptes partenaires qui gèrent le centre' })
  async definirGestionnaires(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: GestionnairesDuCentreDto,
  ) {
    return this.centres.definirGestionnaires(id, dto);
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Get('administration')
  @ApiOperation({ summary: 'Tous les centres, publiés ou non' })
  async listerPourAdministration() {
    return this.centres.listerPourAdministration();
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Post('administration')
  @ApiOperation({ summary: 'Référencer un centre de formation' })
  async creer(@Body() dto: CentreFormationDto) {
    return this.centres.creer(dto);
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Put('administration/:id')
  @ApiOperation({ summary: 'Modifier un centre de formation' })
  async modifier(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CentreFormationDto,
  ) {
    return this.centres.modifier(id, dto);
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Delete('administration/:id')
  @ApiOperation({ summary: 'Supprimer un centre de formation' })
  async supprimer(@Param('id', ParseIntPipe) id: number) {
    return this.centres.supprimer(id);
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Post('administration/:id/logo')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: "Envoyer le logo d'un centre" })
  async logo(
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('Aucun fichier fourni');
    if (!file.mimetype.startsWith('image/')) {
      throw new BadRequestException('Le logo doit être une image');
    }
    const stocke = await this.storage.upload(file, 'logos');
    return this.centres.definirLogo(id, stocke.url);
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Put('administration/:id/formations')
  @ApiOperation({ summary: 'Formations dispensées par le centre' })
  async definirFormations(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: FormationsDuCentreDto,
  ) {
    return this.centres.definirFormations(id, dto);
  }

  @Public()
  @Get()
  @ApiOperation({ summary: 'Centres de formation publiés' })
  async lister(@Query() filtre: CentresFiltreDto) {
    return this.centres.lister(filtre);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Post('catalogues/:id/ouverture')
  @HttpCode(200)
  @ApiOperation({ summary: "Compter l'ouverture d'un catalogue" })
  async ouvrirCatalogue(@Param('id', ParseIntPipe) id: number) {
    return this.catalogues.compterOuverture(id);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Post(':id/consultation')
  @HttpCode(200)
  @ApiOperation({ summary: "Compter la consultation d'une fiche" })
  async consulter(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ConsultationCentreDto,
    @CurrentUser() user?: { id: number; role: string },
    @Headers('user-agent') navigateur?: string,
  ) {
    return this.statistiques.consigner(id, {
      user,
      visiteur: dto.visiteur,
      navigateur,
    });
  }

  @Get(':id/contact')
  @ApiOperation({ summary: 'Personne à contacter, pour un membre connecté' })
  async contact(@Param('id', ParseIntPipe) id: number) {
    return this.centres.contact(id);
  }

  @Public()
  @Get(':id')
  @ApiOperation({ summary: "Fiche publique d'un centre et ses formations" })
  async fiche(@Param('id', ParseIntPipe) id: number) {
    return this.centres.fichePublique(id);
  }
}
