import { createMessageTranslator, SUPPORTED_LOCALES, type Locale } from "../localization";

const rows = {
  title: ["Foto de perfil", "Profile photo", "Foto de perfil", "Photo de profil", "Profilfoto", "Foto del profilo", "プロフィール写真", "Profielfoto"],
  choose: ["Escolher foto", "Choose photo", "Elegir foto", "Choisir une photo", "Foto auswählen", "Scegli foto", "写真を選ぶ", "Foto kiezen"],
  replace: ["Trocar foto", "Replace photo", "Cambiar foto", "Remplacer la photo", "Foto ersetzen", "Sostituisci foto", "写真を変更", "Foto vervangen"],
  preview: ["Prévia do recorte quadrado", "Square crop preview", "Vista previa del recorte cuadrado", "Aperçu du recadrage carré", "Vorschau des quadratischen Ausschnitts", "Anteprima del ritaglio quadrato", "正方形の切り抜きプレビュー", "Voorbeeld van vierkante uitsnede"],
  cropPosition: ["Posição do recorte", "Crop position", "Posición del recorte", "Position du recadrage", "Position des Ausschnitts", "Posizione del ritaglio", "切り抜き位置", "Positie van uitsnede"],
  save: ["Salvar foto", "Save photo", "Guardar foto", "Enregistrer la photo", "Foto speichern", "Salva foto", "写真を保存", "Foto opslaan"],
  remove: ["Remover foto", "Remove photo", "Eliminar foto", "Supprimer la photo", "Foto entfernen", "Rimuovi foto", "写真を削除", "Foto verwijderen"],
  saving: ["Atualizando foto…", "Updating photo…", "Actualizando foto…", "Mise à jour de la photo…", "Foto wird aktualisiert…", "Aggiornamento della foto…", "写真を更新中…", "Foto wordt bijgewerkt…"],
  saved: ["Foto de perfil atualizada.", "Profile photo updated.", "Foto de perfil actualizada.", "Photo de profil mise à jour.", "Profilfoto aktualisiert.", "Foto del profilo aggiornata.", "プロフィール写真を更新しました。", "Profielfoto bijgewerkt."],
  unavailable: ["O envio de fotos está indisponível.", "Photo uploads are unavailable.", "La carga de fotos no está disponible.", "L’envoi de photos est indisponible.", "Das Hochladen von Fotos ist nicht verfügbar.", "Il caricamento delle foto non è disponibile.", "写真をアップロードできません。", "Foto’s uploaden is niet beschikbaar."],
  invalidFile: ["Escolha uma imagem PNG, JPEG ou WebP de até 2 MB.", "Choose a PNG, JPEG, or WebP image up to 2 MB.", "Elige una imagen PNG, JPEG o WebP de hasta 2 MB.", "Choisissez une image PNG, JPEG ou WebP de 2 Mo maximum.", "Wählen Sie ein PNG-, JPEG- oder WebP-Bild mit bis zu 2 MB.", "Scegli un’immagine PNG, JPEG o WebP fino a 2 MB.", "2 MB以下のPNG、JPEGまたはWebP画像を選んでください。", "Kies een PNG-, JPEG- of WebP-afbeelding van maximaal 2 MB."],
  dimensions: ["A imagem tem dimensões acima do limite.", "The image dimensions exceed the limit.", "Las dimensiones de la imagen superan el límite.", "Les dimensions de l’image dépassent la limite.", "Die Bildabmessungen überschreiten den Grenzwert.", "Le dimensioni dell’immagine superano il limite.", "画像の寸法が上限を超えています。", "De afmetingen van de afbeelding overschrijden de limiet."],
  invalidImage: ["Não foi possível abrir a imagem.", "The image could not be opened.", "No se pudo abrir la imagen.", "Impossible d’ouvrir l’image.", "Das Bild konnte nicht geöffnet werden.", "Impossibile aprire l’immagine.", "画像を開けませんでした。", "De afbeelding kon niet worden geopend."],
} as const satisfies Record<string, readonly [string, string, string, string, string, string, string, string]>;

type Message = keyof typeof rows;
const messages = Object.fromEntries(SUPPORTED_LOCALES.map((locale, index) => [
  locale, Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[index]])),
])) as Record<Locale, Record<Message, string>>;

export const photoTranslator = (locale: string) => createMessageTranslator(locale, messages);
