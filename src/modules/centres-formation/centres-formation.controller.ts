import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CentresFormationService } from './centres-formation.service';
import { StorageService } from '../storage/storage.service';
import {
  CentreFormationDto,
  CentresFiltreDto,
  FormationsDuCentreDto,
} from './dto/centre-formation.dto';
import { Public, Roles } from '../../common';
import { RolesGuard } from '../../common/guards';

/**
 * Centres de formation : annuaire public, et gestion par l'administration.
 * Les routes d'administration sont déclarées avant `:id`, qui sinon les
 * capturerait.
 */
@ApiTags('Centres de formation')
@ApiBearerAuth()
@Controller('api/centres-formation')
export class CentresFormationController {
  constructor(
    private centres: CentresFormationService,
    private storage: StorageService,
  ) {}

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
  @Get(':id')
  @ApiOperation({ summary: "Fiche publique d'un centre et ses formations" })
  async fiche(@Param('id', ParseIntPipe) id: number) {
    return this.centres.fichePublique(id);
  }
}
