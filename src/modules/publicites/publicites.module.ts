import { Module } from '@nestjs/common';
import { PublicitesController } from './publicites.controller';
import { PublicitesService } from './publicites.service';
import { StorageModule } from '../storage/storage.module';

/** Annonces publicitaires diffusées en diaporama sur le tableau de bord. */
@Module({
  imports: [StorageModule],
  controllers: [PublicitesController],
  providers: [PublicitesService],
})
export class PublicitesModule {}
