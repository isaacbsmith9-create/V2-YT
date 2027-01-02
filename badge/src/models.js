// Model loading. Some hosts refuse to serve .glb files, so a packed build (tools/pack_web.mjs)
// marks the page with data-models="json" and stores each model as base64 inside a JSON file.
import { GLTFLoader } from 'three/addons/GLTFLoader.js';

const packed = document.documentElement.dataset.models === 'json';
export async function loadModel(url, loader = new GLTFLoader()) {
  if (!packed) return loader.loadAsync(url);
  const r = await fetch(url + '.json'); if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const bin = atob((await r.json()).glb), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return loader.parseAsync(bytes.buffer, '');
}
