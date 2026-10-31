'use strict';

// Escreve um .zip em streaming, arquivo por arquivo, sem segurar tudo na memória.
// Cada entrada é { name, path } (arquivo no disco) ou { name, data } (Buffer).
const fs = require('node:fs');
const zlib = require('node:zlib');

const UTF8_AND_DESCRIPTOR = 0x0808;

function dosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  };
}

// Se quem baixa cancela, a saída fecha sem 'drain': 'aborted' rejeita e tudo é solto.
function write(output, chunk, aborted) {
  if (output.destroyed) return Promise.reject(new Error('Saída fechada antes do fim do pacote.'));
  if (output.write(chunk)) return Promise.resolve();
  return Promise.race([new Promise(resolve => output.once('drain', resolve)), aborted]);
}

async function writeEntry(output, entry, offset, aborted) {
  const name = Buffer.from(entry.name, 'utf8');
  const stamp = dosDateTime(entry.path ? fs.statSync(entry.path).mtime : new Date());
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(UTF8_AND_DESCRIPTOR, 6);
  header.writeUInt16LE(8, 8);
  header.writeUInt16LE(stamp.time, 10);
  header.writeUInt16LE(stamp.date, 12);
  header.writeUInt16LE(name.length, 26);
  await write(output, header, aborted);
  await write(output, name, aborted);

  let crc = 0;
  let size = 0;
  let compressed = 0;
  const deflate = zlib.createDeflateRaw({ level: 6 });
  const source = entry.path ? fs.createReadStream(entry.path) : null;
  const done = new Promise((resolve, reject) => {
    deflate.on('data', chunk => {
      compressed += chunk.length;
      if (!output.write(chunk)) {
        deflate.pause();
        output.once('drain', () => deflate.resume());
      }
    });
    deflate.on('end', resolve);
    deflate.on('error', reject);
    if (source) source.on('error', reject);
  });
  const take = chunk => { crc = zlib.crc32(chunk, crc); size += chunk.length; };
  if (source) {
    source.on('data', take);
    source.pipe(deflate);
  } else {
    take(entry.data);
    deflate.end(entry.data);
  }
  try {
    await Promise.race([done, aborted]);
  } catch (error) {
    if (source) source.destroy();
    deflate.destroy();
    throw error;
  }

  const descriptor = Buffer.alloc(16);
  descriptor.writeUInt32LE(0x08074b50, 0);
  descriptor.writeUInt32LE(crc >>> 0, 4);
  descriptor.writeUInt32LE(compressed, 8);
  descriptor.writeUInt32LE(size, 12);
  await write(output, descriptor, aborted);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(UTF8_AND_DESCRIPTOR, 8);
  central.writeUInt16LE(8, 10);
  central.writeUInt16LE(stamp.time, 12);
  central.writeUInt16LE(stamp.date, 14);
  central.writeUInt32LE(crc >>> 0, 16);
  central.writeUInt32LE(compressed, 20);
  central.writeUInt32LE(size, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt32LE(offset, 42);
  return { record: Buffer.concat([central, name]), length: 30 + name.length + compressed + 16 };
}

async function createZipStream(entries, output) {
  let fail;
  const aborted = new Promise((resolve, reject) => {
    fail = () => reject(new Error('Saída fechada antes do fim do pacote.'));
    output.once('close', fail);
    output.once('error', fail);
  });
  aborted.catch(() => {});
  const records = [];
  let offset = 0;
  for (const entry of entries) {
    const { record, length } = await writeEntry(output, entry, offset, aborted);
    records.push(record);
    offset += length;
  }
  const directory = Buffer.concat(records);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(records.length, 8);
  end.writeUInt16LE(records.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  await write(output, directory, aborted);
  await write(output, end, aborted);
  output.off('close', fail);
  output.off('error', fail);
}

module.exports = { createZipStream };
