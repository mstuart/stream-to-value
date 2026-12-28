// Use the intrinsic tag getter so views from another realm are recognized
// even when their constructors differ from the current realm's constructors.
const getTypedArrayTag = Object.getOwnPropertyDescriptor(
  Object.getPrototypeOf(Uint8Array.prototype),
  Symbol.toStringTag
).get;

function isDataView(value) {
  return (
    ArrayBuffer.isView(value) &&
    Reflect.apply(getTypedArrayTag, value, []) === undefined
  );
}

/**
Consume a `ReadableStream` into a string.

@param {ReadableStream} readableStream - The stream to consume.
@returns {Promise<string>} The concatenated string content.
*/
export async function streamToString(readableStream) {
  let decoder = new TextDecoder();
  let byteContentSeen = false;
  let result = "";

  for await (const chunk of readableStream) {
    if (typeof chunk === "string") {
      if (chunk.length > 0) {
        result += decoder.decode() + chunk;
        decoder = new TextDecoder("utf-8", { ignoreBOM: byteContentSeen });
      }
    } else {
      result += decoder.decode(chunk, { stream: true });
      byteContentSeen ||= chunk.byteLength > 0;
    }
  }

  result += decoder.decode();

  return result;
}

/**
Consume a `ReadableStream` into a `Uint8Array`.

@param {ReadableStream} readableStream - The stream to consume.
@returns {Promise<Uint8Array>} The concatenated bytes.
*/
export async function streamToUint8Array(readableStream) {
  const chunks = [];
  const encoder = new TextEncoder();
  let pendingSurrogate = "";
  let totalLength = 0;

  const append = (bytes) => {
    chunks.push(bytes);
    totalLength += bytes.length;
  };

  for await (const chunk of readableStream) {
    if (typeof chunk === "string") {
      const text = pendingSurrogate + chunk;
      const lastCodeUnit = text.charCodeAt(text.length - 1);
      if (lastCodeUnit >= 0xd8_00 && lastCodeUnit <= 0xdb_ff) {
        pendingSurrogate = text.slice(-1);
        append(encoder.encode(text.slice(0, -1)));
      } else {
        pendingSurrogate = "";
        append(encoder.encode(text));
      }
    } else {
      let bytes = isDataView(chunk)
        ? new Uint8Array(
            new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength)
          )
        : new Uint8Array(chunk);
      if (bytes.buffer === chunk) {
        bytes = bytes.slice();
      }
      if (bytes.length > 0 && pendingSurrogate) {
        append(encoder.encode(pendingSurrogate));
        pendingSurrogate = "";
      }
      append(bytes);
    }
  }

  if (pendingSurrogate) {
    append(encoder.encode(pendingSurrogate));
  }

  const result = new Uint8Array(totalLength);
  let offset = 0;

  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }

  return result;
}

/**
Consume a `ReadableStream` and parse the content as JSON.

@param {ReadableStream} readableStream - The stream to consume.
@returns {Promise<unknown>} The parsed JSON value.
*/
export async function streamToJson(readableStream) {
  const string = await streamToString(readableStream);
  return JSON.parse(string);
}

/**
Consume a `ReadableStream` into an array of chunks.

@param {ReadableStream} readableStream - The stream to consume.
@returns {Promise<unknown[]>} An array of all chunks from the stream.
*/
export async function streamToArray(readableStream) {
  const chunks = [];

  for await (const chunk of readableStream) {
    chunks.push(chunk);
  }

  return chunks;
}
