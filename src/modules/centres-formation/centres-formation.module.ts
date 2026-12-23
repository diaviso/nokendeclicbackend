import { Module } from '@nestjs/common';
import { CentresFormationController } from './centres-formation.controller';
import { CentresFormationService } from './centres-formation.service';
import { CataloguesService } from './catalogues.service';
import { CentresStatistiquesService } from './centres-statistiques.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { StorageModule } from '../storage/storage.module';

/** Centres de formation, reliés aux offres de formation qu'ils dispensent. */
@Module({
  imports: [StorageModule, NotificationsModule],
  controllers: [CentresFormationController],
  providers: [
    CentresFormationService,
    CataloguesService,
    CentresStatistiquesService,
  ],
  exports: [CentresFormationService, CentresStatistiquesService],
})
export class CentresFormationModule {}
