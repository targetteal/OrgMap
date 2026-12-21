import {createMessageTranslator,SUPPORTED_LOCALES,type Locale} from '../../packages/i18n/index.js';

const rows={
 checkingAccess:['Confirmando acesso…','Checking access…','Verificando acceso…','Vérification de l’accès…','Zugriff wird geprüft…','Verifica dell’accesso…','アクセスを確認中…','Toegang controleren…'],
 checkAccessFailed:['Não foi possível confirmar seu acesso. Confira a conexão e tente novamente.','Could not confirm access. Check your connection and try again.','No se pudo confirmar el acceso. Comprueba la conexión e inténtalo de nuevo.','Impossible de confirmer l’accès. Vérifiez votre connexion et réessayez.','Zugriff nicht bestätigt. Prüfe deine Verbindung und versuche es erneut.','Accesso non confermato. Controlla la connessione e riprova.','アクセスを確認できません。接続を確認して再試行してください。','Toegang niet bevestigd. Controleer je verbinding en probeer het opnieuw.'],
 retryAccess:['Tentar novamente','Try again','Volver a intentar','Réessayer','Erneut versuchen','Riprova','再試行','Opnieuw proberen'],
 linkUnavailable:['Link indisponível para esta conta','Link unavailable for this account','Enlace no disponible para esta cuenta','Lien indisponible pour ce compte','Link für dieses Konto nicht verfügbar','Link non disponibile per questo account','このアカウントではリンクを開けません','Link niet beschikbaar voor dit account'],
 linkUnavailableHelp:['Confira se entrou com a conta certa ou peça um convite a quem administra a organização.','Check that you signed in with the right account or ask an organization administrator for an invitation.','Comprueba que usas la cuenta correcta o pide una invitación a quien administra la organización.','Vérifiez le compte utilisé ou demandez une invitation à la personne qui administre l’organisation.','Prüfe dein Konto oder bitte die Organisationsverwaltung um eine Einladung.','Verifica di aver usato l’account corretto o chiedi un invito a chi amministra l’organizzazione.','ログイン中のアカウントを確認するか、組織の管理者に招待を依頼してください。','Controleer of je met het juiste account bent aangemeld of vraag de beheerder van de organisatie om een uitnodiging.'],
 accessLost:['Acesso à organização encerrado','Organization access ended','Acceso a la organización finalizado','Fin de l’accès à l’organisation','Zugriff auf die Organisation beendet','Accesso all’organizzazione terminato','組織へのアクセスが終了しました','Toegang tot de organisatie beëindigd'],
 accessLostHelp:['Sua conta continua ativa. Para voltar, procure quem administra a organização.','Your account is still active. Contact an organization administrator to regain access.','Tu cuenta sigue activa. Para volver, contacta con quien administra la organización.','Votre compte reste actif. Pour revenir, contactez la personne qui administre l’organisation.','Dein Konto ist weiterhin aktiv. Wende dich an die Organisationsverwaltung, um wieder Zugriff zu erhalten.','Il tuo account è ancora attivo. Per rientrare, contatta chi amministra l’organizzazione.','アカウントは引き続き有効です。再度アクセスするには組織の管理者にお問い合わせください。','Je account is nog actief. Neem contact op met de beheerder om weer toegang te krijgen.'],
 deliberations:['Deliberações','Deliberations','Deliberaciones','Délibérations','Deliberationen','Deliberazioni','審議','Deliberaties'],
 collaboration:['Colaboração','Collaboration','Colaboración','Collaboration','Zusammenarbeit','Collaborazione','コラボレーション','Samenwerking'],
 work:['Equipe e trabalho','Team and work','Equipo y trabajo','Équipe et travail','Team und Arbeit','Team e lavoro','チームと仕事','Team en werk'],
 structureSection:['Estrutura organizacional','Organization structure','Estructura organizativa','Structure de l’organisation','Organisationsstruktur','Struttura organizzativa','組織構造','Organisatiestructuur'],
 rolesCircles:['Papéis e Círculos','Roles and Circles','Roles y Círculos','Rôles et Cercles','Rollen und Kreise','Ruoli e Cerchi','ロールとサークル','Rollen en Kringen'],
 history:['Histórico','History','Historial','Historique','Verlauf','Cronologia','履歴','Geschiedenis'],
 historyTitle:['Histórico da organização','Organization history','Historial de la organización','Historique de l’organisation','Organisationsverlauf','Cronologia dell’organizzazione','組織の履歴','Organisatiegeschiedenis'],
 proposals:['Propostas','Proposals','Propuestas','Propositions','Vorschläge','Proposte','提案','Voorstellen'],
 restrictions:['Restrições','Restrictions','Restricciones','Restrictions','Einschränkungen','Restrizioni','制約','Beperkingen'],
 tensions:['Tensões','Tensions','Tensiones','Tensions','Spannungen','Tensioni','テンション','Spanningen'],
 settings:['Configurações','Settings','Configuración','Paramètres','Einstellungen','Impostazioni','設定','Instellingen'],
 mainNavigation:['Navegação principal','Main navigation','Navegación principal','Navigation principale','Hauptnavigation','Navigazione principale','メインナビゲーション','Hoofdnavigatie'],
 openNavigation:['Abrir navegação','Open navigation','Abrir navegación','Ouvrir la navigation','Navigation öffnen','Apri navigazione','ナビゲーションを開く','Navigatie openen'],
 closeNavigation:['Fechar navegação','Close navigation','Cerrar navegación','Fermer la navigation','Navigation schließen','Chiudi navigazione','ナビゲーションを閉じる','Navigatie sluiten'],
 expandNavigation:['Expandir navegação','Expand navigation','Ampliar navegación','Développer la navigation','Navigation erweitern','Espandi navigazione','ナビゲーションを展開','Navigatie uitvouwen'],
 collapseNavigation:['Recolher navegação','Collapse navigation','Contraer navegación','Réduire la navigation','Navigation einklappen','Comprimi navigazione','ナビゲーションを折りたたむ','Navigatie invouwen'],
} as const satisfies Record<string,readonly [string,string,string,string,string,string,string,string]>;

export type ShellMessage=keyof typeof rows;
export const shellMessages=Object.fromEntries(SUPPORTED_LOCALES.map((locale,index)=>[
 locale,Object.fromEntries(Object.entries(rows).map(([key,values])=>[key,values[index]])),
])) as Record<Locale,Record<ShellMessage,string>>;
export const shellTranslator=(locale:string)=>createMessageTranslator(locale,shellMessages);
