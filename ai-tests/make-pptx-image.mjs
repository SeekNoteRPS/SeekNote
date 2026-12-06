import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync, zlibSync } from 'fflate';
// Builds fixtures/slides-image.pptx from fixtures/slides.pptx: slide 2 gets a 4×3 cm PNG
// picture at a fixed position (for the reader's slide-preview image check).
//   node ai-tests/make-pptx-image.mjs
const source = resolve('ai-tests/fixtures/slides.pptx');
const zip = unzipSync(readFileSync(source));

// A 64×48 PNG: accent-green fill with a darker diagonal band (no image library needed).
function png(width, height) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (bytes) => { let c = 0xffffffff; for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out.set(strToU8(type), 4);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
    return out;
  };
  const header = new Uint8Array(13);
  const hv = new DataView(header.buffer);
  hv.setUint32(0, width); hv.setUint32(4, height); header.set([8, 2, 0, 0, 0], 8);
  const raw = new Uint8Array(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 3)] = 0;
    for (let x = 0; x < width; x++) {
      const band = Math.abs(x - y * (width / height)) < 8;
      raw.set(band ? [47, 70, 36] : [95, 122, 75], y * (1 + width * 3) + 1 + x * 3);
    }
  }
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlibSync(raw)), chunk('IEND', new Uint8Array())];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

zip['ppt/media/image1.png'] = png(64, 48);
const types = strFromU8(zip['[Content_Types].xml']);
if (!types.includes('Extension="png"')) zip['[Content_Types].xml'] = strToU8(types.replace('<Default ', '<Default Extension="png" ContentType="image/png"/><Default '));
const relsPath = 'ppt/slides/_rels/slide2.xml.rels';
zip[relsPath] = strToU8(strFromU8(zip[relsPath]).replace('</Relationships>', '<Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/></Relationships>'));
const slidePath = 'ppt/slides/slide2.xml';
const pic = `<p:pic><p:nvPicPr><p:cNvPr id="99" name="Picture 1" descr="Chart"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdImg1"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="5486400" y="3657600"/><a:ext cx="2743200" cy="2057400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
zip[slidePath] = strToU8(strFromU8(zip[slidePath]).replace('</p:spTree>', `${pic}</p:spTree>`));
writeFileSync(resolve('ai-tests/fixtures/slides-image.pptx'), zipSync(zip));
console.log('written ai-tests/fixtures/slides-image.pptx');
