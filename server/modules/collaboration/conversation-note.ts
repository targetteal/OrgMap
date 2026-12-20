import * as Y from "yjs";
import { mergeSnapshot } from "./documents.js";

// Keep only a reference. A page may later move or be shared with readers
// who cannot access the original message. Never copy its body or author.
export function conversationNote(memberId: string, roomId: string, source: URL) {
  const doc = new Y.Doc();
  try {
    const fragment = doc.getXmlFragment("default");
    const channel = new Y.XmlElement("roomReference");
    channel.setAttribute("roomId", roomId);
    fragment.push([channel]);
    if (source.search) {
      const block = new Y.XmlElement("paragraph");
      const text = new Y.XmlText();
      fragment.push([block]);
      block.push([text]);
      text.insert(0, source.searchParams.has("fluxerMessage")
        ? "Abrir mensagem de origem" : "Abrir tópico de origem", { link: { href: source.href } });
    }
    fragment.push([new Y.XmlElement("paragraph")]);
    return mergeSnapshot("page", null, Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64"), memberId);
  } finally {
    doc.destroy();
  }
}
