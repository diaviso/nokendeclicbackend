import { Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { MailModule } from '../../mail/mail.module';
import { ImportUtilisateursController } from './import-utilisateurs.controller';
import { ImportUtilisateursService } from './import-utilisateurs.service';

@Module({
  imports: [
    MailModule,
    MulterModule.register({
      storage: memoryStorage(),
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  ],
  controllers: [ImportUtilisateursController],
  providers: [ImportUtilisateursService],
})
export class ImportUtilisateursModule {}
