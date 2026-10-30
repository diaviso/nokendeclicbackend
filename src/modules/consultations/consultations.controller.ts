import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common';
import { RolesGuard } from '../../common/guards';
import { ConsultationsService } from './consultations.service';

function entier(
  valeur: string | undefined,
  defaut: number,
  min: number,
  max: number,
  nom: string,
): number {
  const n = valeur === undefined || valeur === '' ? defaut : Number(valeur);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new BadRequestException(`Paramètre « ${nom} » invalide.`);
  }
  return n;
}

/**
 * Données nominatives : réservées à l'administration. Un partenaire ne voit pas
 * qui a consulté ses offres.
 */
@ApiTags('Admin')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Roles('ADMIN' as never)
@Controller('api/admin/consultations')
export class ConsultationsController {
  constructor(private readonly consultations: ConsultationsService) {}

  @Get()
  @ApiOperation({ summary: 'Consultations par offre' })
  parOffre(
    @Query('jours') jours?: string,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('tri') tri?: string,
  ) {
    return this.consultations.parOffre({
      jours: entier(jours, 0, 0, 3650, 'jours'),
      q: q?.trim() || undefined,
      page: entier(page, 1, 1, 100000, 'page'),
      tri: tri === 'recentes' ? 'recentes' : 'consultations',
    });
  }

  @Get('offres/:id')
  @ApiOperation({ summary: 'Qui a consulté cette offre, et quand' })
  detail(
    @Param('id', ParseIntPipe) id: number,
    @Query('jours') jours?: string,
    @Query('page') page?: string,
  ) {
    return this.consultations.detail(id, {
      jours: entier(jours, 0, 0, 3650, 'jours'),
      page: entier(page, 1, 1, 100000, 'page'),
    });
  }
}
