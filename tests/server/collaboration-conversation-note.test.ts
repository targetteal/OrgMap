import assert from "node:assert/strict";
import test from "node:test";
import * as Y from "yjs";
import { conversationNote } from "../../server/modules/collaboration/conversation-note.js";
import { channelReturn } from "../../packages/contracts/channel-link.js";

const room = "830476bd-045b-4ff1-935c-4efd03590648";
const member = "71c9b5a9-548d-4616-a78a-db994434f653";
const channel = "/channels/" + room;

test("a personal note references the channel without duplicating private message content", () => {
  for (const query of ["", "?fluxerMessage=22345678901234567", "?fluxerThread=32345678901234567&fluxerMessage=22345678901234567"]) {
    const source = new URL(channel + query, "https://orgmap.example");
    assert.equal(channelReturn(channel + query), channel + query);
    const doc = new Y.Doc();
    try {
      Y.applyUpdate(doc, conversationNote(member, room, source));
      const blocks = doc.getXmlFragment("default").toArray() as Y.XmlElement[];
      assert.equal(blocks.length, query ? 3 : 2);
      assert.equal(blocks[0].nodeName, "roomReference");
      assert.deepEqual(blocks[0].getAttributes(), { roomId: room });
      assert.equal(blocks.at(-1)?.length, 0);
      if (query) {
        const [text] = blocks[1].toArray() as Y.XmlText[];
        assert.equal(text.toDelta()[0].attributes.link.href, source.href);
      }
    } finally { doc.destroy(); }
  }
});

test("channel links cannot smuggle foreign origins, paths or unrecognized anchors", () => {
  for (const path of ["//example.org", channel + "/..", channel + "?other=x",
    channel + "?fluxerMessage=18446744073709551616", channel + "#other"]) {
    assert.equal(channelReturn(path), undefined);
  }
});
