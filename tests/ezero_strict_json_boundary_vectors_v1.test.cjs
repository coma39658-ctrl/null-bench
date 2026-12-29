"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vectors = JSON.parse(fs.readFileSync(
  path.join(__dirname, "fixtures", "ezero_strict_json_boundary_vectors_v1.json"), "utf8"
));

function reject(code, message) {
  const error = new Error(message || code);
  error.code = code;
  throw error;
}

function assertUnicodeScalarString(value) {
  for (let i = 0; i < value.length; i++) {
    const unit = value.charCodeAt(i);
    if (unit >= 0xD800 && unit <= 0xDBFF) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xDC00 && next <= 0xDFFF)) reject("REJECT_INVALID_UNICODE");
      i++;
    } else if (unit >= 0xDC00 && unit <= 0xDFFF) {
      reject("REJECT_INVALID_UNICODE");
    }
  }
  if (value.normalize("NFC") !== value) reject("REJECT_NON_NFC");
}

function parseStrictJsonBytes(bytes) {
  let source;
  try {
    source = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    reject("REJECT_UTF8");
  }

  let index = 0;
  const whitespace = () => {
    while (source[index] === " " || source[index] === "\t" ||
           source[index] === "\n" || source[index] === "\r") index++;
  };

  function parseString() {
    const start = index;
    if (source[index] !== '"') reject("REJECT_SYNTAX");
    index++;
    while (index < source.length) {
      const ch = source.charCodeAt(index);
      if (ch === 0x22) {
        index++;
        let value;
        try {
          value = JSON.parse(source.slice(start, index));
        } catch {
          reject("REJECT_SYNTAX");
        }
        assertUnicodeScalarString(value);
        return value;
      }
      if (ch < 0x20) reject("REJECT_SYNTAX");
      if (ch === 0x5C) {
        index++;
        if (index >= source.length) reject("REJECT_SYNTAX");
        index++;
      } else {
        index++;
      }
    }
    reject("REJECT_SYNTAX");
  }

  function parseNumber() {
    const rest = source.slice(index);
    const match = /^-?(?:0|[1-9][0-9]*)/.exec(rest);
    if (!match) reject("REJECT_SYNTAX");
    const token = match[0];
    index += token.length;
    const number = Number(token);
    if (Object.is(number, -0)) reject("REJECT_NEGATIVE_ZERO");
    if (!Number.isSafeInteger(number)) reject("REJECT_UNSAFE_INTEGER");
  }

  function parseValue() {
    whitespace();
    const ch = source[index];
    if (ch === '"') {
      parseString();
      return;
    }
    if (ch === "{") {
      index++;
      whitespace();
      const keys = new Set();
      if (source[index] === "}") {
        index++;
        return;
      }
      while (true) {
        whitespace();
        const key = parseString();
        if (keys.has(key)) reject("REJECT_DUPLICATE_KEY");
        keys.add(key);
        whitespace();
        if (source[index] !== ":") reject("REJECT_SYNTAX");
        index++;
        parseValue();
        whitespace();
        if (source[index] === "}") {
          index++;
          return;
        }
        if (source[index] !== ",") reject("REJECT_SYNTAX");
        index++;
      }
    }
    if (ch === "[") {
      index++;
      whitespace();
      if (source[index] === "]") {
        index++;
        return;
      }
      while (true) {
        parseValue();
        whitespace();
        if (source[index] === "]") {
          index++;
          return;
        }
        if (source[index] !== ",") reject("REJECT_SYNTAX");
        index++;
      }
    }
    for (const literal of ["true", "false", "null"]) {
      if (source.startsWith(literal, index)) {
        index += literal.length;
        return;
      }
    }
    parseNumber();
  }

  parseValue();
  whitespace();
  if (index !== source.length) reject("REJECT_TRAILING_DATA");
  try {
    return JSON.parse(source);
  } catch {
    reject("REJECT_SYNTAX");
  }
}

test("strict JSON boundary vectors match expected accept/reject outcomes", () => {
  for (const vector of vectors.cases) {
    const bytes = Buffer.from(vector.hex, "hex");
    if (vector.expect === "ACCEPT") {
      assert.doesNotThrow(() => parseStrictJsonBytes(bytes), vector.id);
    } else {
      assert.throws(
        () => parseStrictJsonBytes(bytes),
        error => error.code === vector.expect,
        vector.id
      );
    }
  }
});

test("escaped and literal duplicate keys collide after JSON string decoding", () => {
  const bytes = Buffer.from('{"key":1,"\\u006bey":2}', "utf8");
  assert.throws(() => parseStrictJsonBytes(bytes), error => error.code === "REJECT_DUPLICATE_KEY");
});

test("valid nested JSON with NFC Unicode is accepted", () => {
  const bytes = Buffer.from('{"outer":[{"label":"مرحبا","accent":"é"}],"enabled":true}', "utf8");
  assert.deepEqual(parseStrictJsonBytes(bytes), {
    outer: [{ label: "مرحبا", accent: "é" }],
    enabled: true
  });
});

test("duplicate detection applies inside nested objects", () => {
  const bytes = Buffer.from('{"outer":{"x":1,"x":2}}', "utf8");
  assert.throws(() => parseStrictJsonBytes(bytes), error => error.code === "REJECT_DUPLICATE_KEY");
});

test("UTF-8 BOM is not silently stripped", () => {
  const bytes = Buffer.from([0xEF, 0xBB, 0xBF, 0x7B, 0x7D]);
  assert.throws(() => parseStrictJsonBytes(bytes), error => error.code === "REJECT_SYNTAX");
});
