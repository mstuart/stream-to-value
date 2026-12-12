import test from "ava";
import {
  streamToArray,
  streamToJson,
  streamToString,
  streamToUint8Array,
} from "./index.js";

function createStringStream(...chunks) {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }

      controller.close();
    },
  });
}

function createByteStream(...chunks) {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(new Uint8Array(chunk));
      }

      controller.close();
    },
  });
}

function createEmptyStream() {
  return new ReadableStream({
    start(controller) {
      controller.close();
    },
  });
}

// StreamToString tests

test("streamToString - single string chunk", async (t) => {
  const stream = createStringStream("hello");
  const result = await streamToString(stream);
  t.is(result, "hello");
});

test("streamToString - multiple string chunks", async (t) => {
  const stream = createStringStream("hello", " ", "world");
  const result = await streamToString(stream);
  t.is(result, "hello world");
});

test("streamToString - Uint8Array chunks", async (t) => {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode("hello"));
      controller.enqueue(encoder.encode(" world"));
      controller.close();
    },
  });
  const result = await streamToString(stream);
  t.is(result, "hello world");
});

test("streamToString - empty stream", async (t) => {
  const stream = createEmptyStream();
  const result = await streamToString(stream);
  t.is(result, "");
});

test("streamToString - unicode content", async (t) => {
  const stream = createStringStream("hello ", "\u{1F600}", " world");
  const result = await streamToString(stream);
  t.is(result, "hello \u{1F600} world");
});

test("streamToString - decodes unicode split across byte chunks", async (t) => {
  const encoded = new TextEncoder().encode("A\u{1F600}B");
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoded.slice(0, 3));
      controller.enqueue(encoded.slice(3));
      controller.close();
    },
  });

  t.is(await streamToString(stream), "A\u{1F600}B");
});

// StreamToUint8Array tests

test("streamToUint8Array - single chunk", async (t) => {
  const stream = createByteStream([1, 2, 3]);
  const result = await streamToUint8Array(stream);
  t.deepEqual(result, new Uint8Array([1, 2, 3]));
});

test("streamToUint8Array - multiple chunks", async (t) => {
  const stream = createByteStream([1, 2], [3, 4], [5]);
  const result = await streamToUint8Array(stream);
  t.deepEqual(result, new Uint8Array([1, 2, 3, 4, 5]));
});

test("streamToUint8Array - empty stream", async (t) => {
  const stream = createEmptyStream();
  const result = await streamToUint8Array(stream);
  t.deepEqual(result, new Uint8Array([]));
});

test("streamToUint8Array - reads DataView chunks in byte order", async (t) => {
  const buffer = new Uint8Array([10, 20, 30, 40]);
  const view = new DataView(buffer.buffer, 1, 2);
  const stream = ReadableStream.from([view, new Uint8Array([50])]);
  const result = await streamToUint8Array(stream);
  t.deepEqual(result, new Uint8Array([20, 30, 50]));
});

test("streamToUint8Array - string chunks are encoded", async (t) => {
  const stream = createStringStream("hi");
  const result = await streamToUint8Array(stream);
  t.deepEqual(result, new TextEncoder().encode("hi"));
});

test("streamToUint8Array - large chunks", async (t) => {
  const big = Array.from({ length: 1000 }, (_, i) => i % 256);
  const stream = createByteStream(big);
  const result = await streamToUint8Array(stream);
  t.is(result.length, 1000);
  t.is(result[0], 0);
  t.is(result[999], 999 % 256);
});

// StreamToJson tests

test("streamToJson - valid JSON object", async (t) => {
  const stream = createStringStream('{"key":"value"}');
  const result = await streamToJson(stream);
  t.deepEqual(result, { key: "value" });
});

test("streamToJson - JSON array", async (t) => {
  const stream = createStringStream("[1,2,3]");
  const result = await streamToJson(stream);
  t.deepEqual(result, [1, 2, 3]);
});

test("streamToJson - multi-chunk JSON", async (t) => {
  const stream = createStringStream('{"he', 'llo":', '"world"}');
  const result = await streamToJson(stream);
  t.deepEqual(result, { hello: "world" });
});

test("streamToJson - JSON number", async (t) => {
  const stream = createStringStream("42");
  const result = await streamToJson(stream);
  t.is(result, 42);
});

test("streamToJson - JSON null", async (t) => {
  const stream = createStringStream("null");
  const result = await streamToJson(stream);
  t.is(result, null);
});

test("streamToJson - invalid JSON throws", async (t) => {
  const stream = createStringStream("not json");
  await t.throwsAsync(() => streamToJson(stream), { instanceOf: SyntaxError });
});

// StreamToArray tests

test("streamToArray - collects string chunks", async (t) => {
  const stream = createStringStream("a", "b", "c");
  const result = await streamToArray(stream);
  t.deepEqual(result, ["a", "b", "c"]);
});

test("streamToArray - collects byte chunks", async (t) => {
  const stream = createByteStream([1], [2], [3]);
  const result = await streamToArray(stream);
  t.is(result.length, 3);
  t.deepEqual(result[0], new Uint8Array([1]));
  t.deepEqual(result[1], new Uint8Array([2]));
  t.deepEqual(result[2], new Uint8Array([3]));
});

test("streamToArray - empty stream returns empty array", async (t) => {
  const stream = createEmptyStream();
  const result = await streamToArray(stream);
  t.deepEqual(result, []);
});

test("streamToArray - single chunk", async (t) => {
  const stream = createStringStream("only");
  const result = await streamToArray(stream);
  t.deepEqual(result, ["only"]);
});

test("streamToArray - preserves chunk types", async (t) => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue("string");
      controller.enqueue(42);
      controller.enqueue(null);
      controller.close();
    },
  });
  const result = await streamToArray(stream);
  t.deepEqual(result, ["string", 42, null]);
});

test("streamToArray preserves object references and repeated chunks", async (t) => {
  const first = { value: 1 };
  const second = { value: 2 };
  const result = await streamToArray(
    ReadableStream.from([first, second, first])
  );

  t.is(result.length, 3);
  t.is(result[0], first);
  t.is(result[1], second);
  t.is(result[2], first);
});

for (const consume of [
  streamToString,
  streamToUint8Array,
  streamToJson,
  streamToArray,
]) {
  test(`${consume.name} propagates upstream errors and releases the reader`, async (t) => {
    const error = new Error("source failed");
    let first = true;
    const stream = new ReadableStream(
      {
        pull(controller) {
          if (first) {
            first = false;
            controller.enqueue("42");
          } else {
            controller.error(error);
          }
        },
      },
      { highWaterMark: 0 }
    );

    t.is(await t.throwsAsync(() => consume(stream)), error);
    t.false(stream.locked);
  });
}

test("streamToUint8Array snapshots a reused ArrayBuffer on each read", async (t) => {
  const bytes = new Uint8Array([10, 20]);
  function* chunks() {
    yield bytes.buffer;
    bytes.set([30, 40]);
    yield bytes.buffer;
  }

  t.deepEqual(
    await streamToUint8Array(ReadableStream.from(chunks())),
    new Uint8Array([10, 20, 30, 40])
  );
});
