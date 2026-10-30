import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Res,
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
import type { Response } from 'express';
import { CurrentUser, Roles } from '../../common';
import { RolesGuard } from '../../common/guards';
import { ImportUtilisateursService } from './import-utilisateurs.service';

@ApiTags('Admin')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Roles('ADMIN' as never)
@Controller('api/admin/import-utilisateurs')
export class ImportUtilisateursController {
  constructor(private readonly service: ImportUtilisateursService) {}

  @Get('modele')
  @ApiOperation({ summary: 'Modèle Excel à remplir' })
  async modele(@Res() reponse: Response) {
    const classeur = this.service.modele();
    reponse.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    reponse.setHeader(
      'Content-Disposition',
      'attachment; filename="noken-modele-import-utilisateurs.xlsx"',
    );
    await classeur.xlsx.write(reponse);
    reponse.end();
  }

  @Get('bilan')
  @ApiOperation({
    summary: 'Comptes importés : activés, en attente, à inviter',
  })
  bilan() {
    return this.service.bilan();
  }

  @Post('analyse')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Lit le fichier et rend le verdict, sans rien créer',
  })
  analyse(@UploadedFile() fichier: Express.Multer.File) {
    return this.service.analyser(fichier);
  }

  @Post('confirmer')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Crée les comptes du fichier' })
  confirmer(
    @UploadedFile() fichier: Express.Multer.File,
    @Body('envoyerInvitations') envoyerInvitations: string,
    @CurrentUser('id') adminId: number,
  ) {
    return this.service.confirmer(
      fichier,
      adminId,
      envoyerInvitations !== 'false',
    );
  }

  @Post('relancer')
  @HttpCode(200)
  @ApiOperation({ summary: 'Renvoie les invitations en attente' })
  relancer() {
    return this.service.relancer();
  }
}
