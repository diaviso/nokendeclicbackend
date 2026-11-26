import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseBoolPipe,
  ParseIntPipe,
  Post,
  Put,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { PublicitesService } from './publicites.service';
import { StorageService } from '../storage/storage.service';
import { OrdrePublicitesDto, PubliciteDto } from './dto/publicite.dto';
import { Public, Roles } from '../../common';
import { RolesGuard } from '../../common/guards';

/**
 * Annonces publicitaires du tableau de bord. Les routes d'administration sont
 * déclarées avant `:id`, qui sinon les capturerait.
 */
@ApiTags('Publicités')
@ApiBearerAuth()
@Controller('api/publicites')
export class PublicitesController {
  constructor(
    private publicites: PublicitesService,
    private storage: StorageService,
  ) {}

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Get('administration')
  @ApiOperation({ summary: 'Toutes les annonces, avec vues et clics' })
  async listerPourAdministration() {
    return this.publicites.listerPourAdministration();
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Post('administration')
  @ApiOperation({ summary: 'Créer une annonce' })
  async creer(@Body() dto: PubliciteDto) {
    return this.publicites.creer(dto);
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Put('administration/ordre')
  @ApiOperation({ summary: 'Réordonner le diaporama' })
  async reordonner(@Body() dto: OrdrePublicitesDto) {
    return this.publicites.reordonner(dto);
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Put('administration/:id')
  @ApiOperation({ summary: 'Modifier une annonce' })
  async modifier(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: PubliciteDto,
  ) {
    return this.publicites.modifier(id, dto);
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Put('administration/:id/active/:etat')
  @ApiOperation({ summary: 'Activer ou suspendre une annonce' })
  async basculer(
    @Param('id', ParseIntPipe) id: number,
    @Param('etat', ParseBoolPipe) etat: boolean,
  ) {
    return this.publicites.basculer(id, etat);
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Delete('administration/:id')
  @ApiOperation({ summary: 'Supprimer une annonce' })
  async supprimer(@Param('id', ParseIntPipe) id: number) {
    const supprimee = await this.publicites.supprimer(id);
    await this.retirerFichier(supprimee.imageUrl);
    return { ok: true };
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Post('administration/:id/image')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: "Envoyer le visuel d'une annonce" })
  async image(
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('Aucun fichier fourni');
    if (!file.mimetype.startsWith('image/')) {
      throw new BadRequestException('Le visuel doit être une image');
    }
    const stocke = await this.storage.upload(file, 'publicites');
    const { avant, apres } = await this.publicites.definirImage(id, stocke.url);
    await this.retirerFichier(avant.imageUrl);
    return apres;
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN' as any)
  @Delete('administration/:id/image')
  @ApiOperation({ summary: "Retirer le visuel d'une annonce" })
  async retirerImage(@Param('id', ParseIntPipe) id: number) {
    const { avant, apres } = await this.publicites.definirImage(id, null);
    await this.retirerFichier(avant.imageUrl);
    return apres;
  }

  @Public()
  @Get()
  @ApiOperation({ summary: 'Annonces en cours de diffusion' })
  async enDiffusion() {
    return this.publicites.enDiffusion();
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Post(':id/vue')
  @HttpCode(200)
  @ApiOperation({ summary: "Compter l'affichage d'une annonce" })
  async vue(@Param('id', ParseIntPipe) id: number) {
    return this.publicites.compter(id, 'vues');
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post(':id/clic')
  @HttpCode(200)
  @ApiOperation({ summary: 'Compter un clic sur une annonce' })
  async clic(@Param('id', ParseIntPipe) id: number) {
    return this.publicites.compter(id, 'clics');
  }

  /** Un visuel remplacé ne doit pas rester à payer dans le stockage. */
  private async retirerFichier(url?: string | null) {
    if (!url) return;
    try {
      await this.storage.delete(url);
    } catch {
      // Fichier déjà absent : l'annonce est à jour, rien d'autre à faire.
    }
  }
}
