import { Module } from '@nestjs/common';
import { CentresFormationController } from './centres-formation.controller';
import { CentresFormationService } from './centres-formation.service';
import { StorageModule } from '../storage/storage.module';

/** Centres de formation, reliés aux offres de formation qu'ils dispensent. */
@Module({
  imports: [StorageModule],
  controllers: [CentresFormationController],
  providers: [CentresFormationService],
  exports: [CentresFormationService],
})
export class CentresFormationModule {}
