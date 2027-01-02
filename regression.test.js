import { runInNewContext } from "node:vm";
import test from "ava";
import { streamToString, streamToUint8Array } from "./index.js";

test("mixed string chunks flush pending UTF-8 bytes in source order", async (t) => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([0xe2]));
      controller.enqueue("middle");
      controller.enqueue(new TextEncoder().encode("end"));
      controller.close();
    },
  });
  t.is(await streamToString(stream), "\uFFFDmiddleend");
});

test("empty string chunks do not interrupt a split UTF-8 character", async (t) => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([0xf0, 0x9f]));
      controller.enqueue("");
      controller.enqueue(new Uint8Array([0x98, 0x80]));
      controller.close();
    },
  });
  t.is(await streamToString(stream), "\u{1f600}");
});

test("string boundaries preserve mid-stream byte-order marks", async (t) => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("a"));
      controller.enqueue("x");
      controller.enqueue(new Uint8Array([0xef, 0xbb, 0xbf, 0x62]));
      controller.close();
    },
  });
  t.is(await streamToString(stream), "ax\uFEFFb");
});

test("the leading byte-order mark is still stripped from the first byte run", async (t) => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue("prefix");
      controller.enqueue(new Uint8Array([0xef, 0xbb, 0xbf, 0x62]));
      controller.close();
    },
  });
  t.is(await streamToString(stream), "prefixb");
});

test("collects the visible bytes of a DataView from another realm", async (t) => {
  const [view, typedArray] = runInNewContext(`[
    new DataView(new Uint8Array([10, 20, 30, 40]).buffer, 1, 2),
    new Uint8Array([50]),
  ]`);
  const result = await streamToUint8Array(
    ReadableStream.from([view, typedArray])
  );

  t.deepEqual(result, new Uint8Array([20, 30, 50]));
});

test("rejects stream chunks that are neither strings nor buffers", async (t) => {
  for (const chunk of [3, { length: 1, 0: 42 }]) {
    // biome-ignore lint/performance/noAwaitInLoops: Verify each independent stream rejects.
    await t.throwsAsync(streamToUint8Array(ReadableStream.from([chunk])), {
      instanceOf: TypeError,
    });
  }
});

test("collects raw buffers from another realm", async (t) => {
  const buffers = runInNewContext(`[
    new Uint8Array([21, 22]).buffer,
    new Uint8Array(new SharedArrayBuffer(1)).fill(23).buffer,
  ]`);
  const result = await streamToUint8Array(ReadableStream.from(buffers));
  t.deepEqual(result, new Uint8Array([21, 22, 23]));
});

test("collects the visible bytes of wider and BigInt typed arrays", async (t) => {
  const first = new Uint8Array([10, 20, 30, 40, 50, 60]);
  const second = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
  const view = new Uint16Array(first.buffer, 2, 2);
  const bigintView = new BigInt64Array(second.buffer);

  const result = await streamToUint8Array(
    ReadableStream.from([view, bigintView])
  );

  t.deepEqual(result, new Uint8Array([30, 40, 50, 60, ...second]));
});
