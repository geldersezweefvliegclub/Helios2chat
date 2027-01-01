import { Module } from '@nestjs/common';
import { ErrorMailService } from '../../common/error-mail.service';
import { GoogleModule } from '../google.module';
import { ChatAbonnementService } from './chat-abonnement.service';
import { ChatBerichtOntvanger } from './chat-bericht.ontvanger';

// ontvangt de berichten van gebruikers in onze Google Chat spaces en verstuurt ze als CHAT_BERICHT event
@Module({
  imports: [GoogleModule],
  providers: [ChatAbonnementService, ChatBerichtOntvanger, ErrorMailService],
})
export class SubscriptionModule {}
