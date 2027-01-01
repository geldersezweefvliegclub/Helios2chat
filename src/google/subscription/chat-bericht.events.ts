import { chat_v1 } from 'googleapis';

// verstuurd door ChatBerichtOntvanger voor ieder bericht dat een gebruiker in een van onze spaces plaatst.
// Pub/Sub kan hetzelfde bericht vaker afleveren: bericht.name is de unieke sleutel
export const CHAT_BERICHT = 'chat.bericht';

export class ChatBerichtEvent {
  constructor(
    public readonly space: string,                    // spaces/AAAAxxxx
    public readonly thread: string | undefined,       // spaces/AAAAxxxx/threads/BBBBxxxx
    public readonly isReactie: boolean,               // reactie in een thread of met een citaat, anders een nieuw bericht
    // het geciteerde bericht (spaces/AAAAxxxx/messages/CCCCxxxx). Een reactie met een citaat krijgt in Google Chat een eigen
    // thread; bij een reactie in een thread zonder citaat is alleen de thread bekend
    public readonly citaat: string | undefined,
    public readonly bericht: chat_v1.Schema$Message,  // het hele bericht uit de Chat API (name, text, sender, createTime, ...)
  ) {}
}
