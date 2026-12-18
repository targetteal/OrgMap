import { XmlElement, type Doc } from "yjs";
export const referenceNode = "roomReference";
export function appendReference(doc: Doc, roomId: string, messageId?: string) {
  const reference = new XmlElement(referenceNode);
  reference.setAttribute("roomId", roomId);
  if (messageId) reference.setAttribute("messageId", messageId);
  doc.getXmlFragment("default").push([reference]);
}
