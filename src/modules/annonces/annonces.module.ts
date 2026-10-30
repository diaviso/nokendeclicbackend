import { Module } from '@nestjs/common';
import { MailModule } from '../../mail/mail.module';
import { NotificationsModule } from '../notifications/notifications.module';
import {
  AnnoncesController,
  DesabonnementController,
} from './annonces.controller';
import { AnnoncesService } from './annonces.service';

/** Messages groupés de l'administration. */
@Module({
  imports: [MailModule, NotificationsModule],
  controllers: [AnnoncesController, DesabonnementController],
  providers: [AnnoncesService],
})
export class AnnoncesModule {}
