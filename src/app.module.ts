import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD, APP_FILTER } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';

import { configuration } from './config';
import { PrismaModule } from './prisma';
import { JwtAuthGuard, AllExceptionsFilter } from './common';

import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { OffresModule } from './modules/offres/offres.module';
import { CVModule } from './modules/cv/cv.module';
import { ProfilsModule } from './modules/profils/profils.module';
import { PartenaireModule } from './modules/partenaire/partenaire.module';
import { CentresFormationModule } from './modules/centres-formation/centres-formation.module';
import { PublicitesModule } from './modules/publicites/publicites.module';
import { MessagesModule } from './modules/messages/messages.module';
import { CommentairesModule } from './modules/commentaires/commentaires.module';
import { RetoursModule } from './modules/retours/retours.module';
import { ChatbotModule } from './modules/chatbot/chatbot.module';
import { AdminModule } from './modules/admin/admin.module';
import { FavoritesModule } from './modules/favorites/favorites.module';
import { MailModule } from './mail/mail.module';
import { MessagingModule } from './modules/messaging/messaging.module';
import { GroupesModule } from './modules/groupes/groupes.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { UploadModule } from './modules/upload/upload.module';
import { FeedbackModule } from './modules/feedback/feedback.module';
import { StorageModule } from './modules/storage/storage.module';
import { TypesOffresModule } from './modules/types-offres/types-offres.module';
import { LikesModule } from './modules/likes/likes.module';
import { AgentsIaModule } from './modules/agents-ia/agents-ia.module';
import { MediasModule } from './modules/medias/medias.module';
import { ConsultationsModule } from './modules/consultations/consultations.module';
import { AnnoncesModule } from './modules/annonces/annonces.module';
import { ImportUtilisateursModule } from './modules/import-utilisateurs/import-utilisateurs.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
    }),
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 100,
      },
    ]),
    PrismaModule,
    StorageModule,
    AuthModule,
    UsersModule,
    TypesOffresModule,
    OffresModule,
    CVModule,
    ProfilsModule,
    PartenaireModule,
    CentresFormationModule,
    PublicitesModule,
    MessagesModule,
    CommentairesModule,
    RetoursModule,
    ChatbotModule,
    AdminModule,
    FavoritesModule,
    LikesModule,
    AgentsIaModule,
    MediasModule,
    ConsultationsModule,
    AnnoncesModule,
    ImportUtilisateursModule,
    MailModule,
    MessagingModule,
    GroupesModule,
    NotificationsModule,
    UploadModule,
    FeedbackModule,
    // ServeStaticModule retiré : les fichiers ne sont plus servis depuis le
    // disque du conteneur (éphémère sur Railway) mais depuis Cloudflare R2.
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
  ],
})
export class AppModule {}
