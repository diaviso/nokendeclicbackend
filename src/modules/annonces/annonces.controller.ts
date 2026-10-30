import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, Roles } from '../../common';
import { RolesGuard } from '../../common/guards';
import { AnnoncesService } from './annonces.service';
import { ApercuAnnonceDto, EnvoyerAnnonceDto } from './dto';

@ApiTags('Admin')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Roles('ADMIN' as never)
@Controller('api/admin/annonces')
export class AnnoncesController {
  constructor(private readonly annonces: AnnoncesService) {}

  @Get()
  @ApiOperation({ summary: 'Historique des annonces' })
  historique() {
    return this.annonces.historique();
  }

  @Get('options')
  @ApiOperation({ summary: 'Départements présents, et quota e-mail du jour' })
  options() {
    return this.annonces.options();
  }

  @Post('apercu')
  @HttpCode(200)
  @ApiOperation({ summary: 'Nombre de destinataires, sans rien envoyer' })
  apercu(@Body() dto: ApercuAnnonceDto) {
    return this.annonces.apercu(dto.filtres ?? {});
  }

  @Post()
  @ApiOperation({ summary: 'Envoyer une annonce' })
  envoyer(@CurrentUser('id') adminId: number, @Body() dto: EnvoyerAnnonceDto) {
    return this.annonces.envoyer(adminId, dto);
  }
}

/** Lien de désabonnement des e-mails : sans connexion, signé. */
@ApiTags('Annonces')
@Controller('api/annonces')
export class DesabonnementController {
  constructor(private readonly annonces: AnnoncesService) {}

  @Public()
  @Get('desabonnement')
  @Header('Content-Type', 'text/html; charset=utf-8')
  desabonner(
    @Query('u') u: string,
    @Query('t') t: string,
    @Query('action') action?: string,
  ) {
    return this.annonces.desabonner(Number(u), t, action === 'reabonner');
  }
}
