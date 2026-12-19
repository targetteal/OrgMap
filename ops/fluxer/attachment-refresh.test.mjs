import assert from "node:assert/strict";
import { test } from "node:test";
import { Readable } from "node:stream";
import { attachmentRefreshBody } from "./attachment-refresh.mjs";

const origin = "http://localhost:19780";
const channel = "123456789012345678";
const attachment = "123456789012345679";
const file = origin + "/media/attachments/" + channel + "/" + attachment + "/pauta.txt";
function request(values, token = "session") {
  const text = JSON.stringify({ attachment_urls: values });
  return Object.assign(Readable.from([Buffer.from(text)]), {
    method: "POST",
    headers: { authorization: token },
  });
}

test("URL renewal checks each channel once with the caller's credential", async () => {
  const checked = [];
  const result = await attachmentRefreshBody(request([file, file + "?signed=example"]), origin, async (...input) => {
    checked.push(input);
    return true;
  });
  assert.deepEqual(checked, [[channel, "session"]]);
  assert.equal(JSON.parse(result).attachment_urls.length, 2);
});

test("URL renewal rejects unresolved access, invalid asset paths and foreign origins", async () => {
  for (const decision of [false, undefined]) {
    assert.equal(await attachmentRefreshBody(request([file]), origin, async () => decision), undefined);
  }
  for (const wrong of [file.replace(origin, "https://external.invalid"), origin + "/media/" + attachment]) {
    assert.equal(await attachmentRefreshBody(request([wrong]), origin, async () => {
      throw Error("invalid paths must not call the service");
    }), undefined);
  }
  assert.equal(await attachmentRefreshBody(request([file], null), origin, async () => true), undefined);
});
